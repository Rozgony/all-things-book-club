package services

import (
	"context"
	"errors"
	"fmt"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/all-things-book-club/internal/crypto"
	"github.com/all-things-book-club/internal/db"
)

// Topic types. PERSONAL topics belong to a single user and no chapter, WHEEL
// topics are submitted to a meeting and appear on its spin wheel, and
// DISCUSSION topics are added during a meeting and never appear on the wheel.
const (
	TopicTypePersonal   = "PERSONAL"
	TopicTypeWheel      = "WHEEL"
	TopicTypeDiscussion = "DISCUSSION"
)

var (
	ErrInvalidTopic  = errors.New("invalid topic")
	ErrNotTopicOwner = errors.New("only the topic's owner can remove it")
)

type TopicService struct {
	db *pgxpool.Pool
}

func NewTopicService(db *pgxpool.Pool) *TopicService {
	return &TopicService{db: db}
}

type TopicInput struct {
	Type          string `json:"type"`
	MeetingID     string `json:"meetingId"`
	EncryptedBlob []byte `json:"encryptedBlob"`
	Nonce         []byte `json:"nonce"`
}

type Topic struct {
	ID            string   `json:"id"`
	Type          string   `json:"type"`
	OwnerID       *string  `json:"ownerId"`
	ChapterID     *string  `json:"chapterId"`
	MeetingID     *string  `json:"meetingId"`
	Status        string   `json:"status"`
	EncryptedBlob []byte   `json:"encryptedBlob"`
	Nonce         []byte   `json:"nonce"`
	ThemeIDs      []string `json:"themeIds"`
}

// topicColumns is the column list every Topic scan expects, in order.
const topicColumns = `id, type, owner_id, chapter_id, meeting_id, status, encrypted_blob, nonce`

func scanTopic(row interface{ Scan(dest ...any) error }, t *Topic) error {
	return row.Scan(&t.ID, &t.Type, &t.OwnerID, &t.ChapterID, &t.MeetingID, &t.Status, &t.EncryptedBlob, &t.Nonce)
}

type topicOp int

const (
	topicOpEdit topicOp = iota
	topicOpSetStatus
	topicOpDelete
)

// topicRow is the slice of a topic needed to decide who may act on it.
type topicRow struct {
	Type      string
	OwnerID   *string
	ChapterID *string
}

// authorizeTopic applies the per-type permission rules to a loaded topic.
// isMember reports whether userID belongs to the topic's chapter; it is
// always false for personal topics, which have no chapter.
//
//   - PERSONAL: only the owner can edit or delete.
//   - DISCUSSION: any chapter member can edit or delete.
//   - WHEEL: any chapter member can edit and change status, but only the
//     owner can delete. Topics from before owners were recorded (no owner)
//     can be deleted by any member, since nobody else could remove them.
//
// Status only applies to WHEEL topics.
func authorizeTopic(t topicRow, op topicOp, userID string, isMember bool) error {
	isOwner := t.OwnerID != nil && *t.OwnerID == userID

	switch t.Type {
	case TopicTypePersonal:
		if op == topicOpSetStatus {
			return ErrInvalidTopic
		}
		if !isOwner {
			return db.ErrNotMember
		}
	case TopicTypeDiscussion:
		if op == topicOpSetStatus {
			return ErrInvalidTopic
		}
		if !isMember {
			return db.ErrNotMember
		}
	default:
		if !isMember {
			return db.ErrNotMember
		}
		if op == topicOpDelete && t.OwnerID != nil && !isOwner {
			return ErrNotTopicOwner
		}
	}
	return nil
}

// authorize loads a topic and checks that userID may perform op on it.
func (s *TopicService) authorize(ctx context.Context, topicID string, op topicOp, userID string) error {
	var t topicRow
	err := s.db.QueryRow(ctx, `SELECT type, owner_id, chapter_id FROM topics WHERE id = $1`, topicID).
		Scan(&t.Type, &t.OwnerID, &t.ChapterID)
	if err != nil {
		return fmt.Errorf("find topic: %w", err)
	}

	isMember := false
	if t.ChapterID != nil {
		isMember, err = db.IsMember(ctx, s.db, *t.ChapterID, userID)
		if err != nil {
			return err
		}
	}
	return authorizeTopic(t, op, userID, isMember)
}

// Create adds a topic. WHEEL and DISCUSSION topics are attached to a meeting
// (and take their chapter from it); the caller must be a member of that
// chapter. PERSONAL topics are attached to nothing.
func (s *TopicService) Create(ctx context.Context, input TopicInput, userID string) (*Topic, error) {
	topicType := input.Type
	if topicType == "" {
		topicType = TopicTypeWheel
	}

	var chapterID, meetingID *string
	switch topicType {
	case TopicTypePersonal:
		if input.MeetingID != "" {
			return nil, ErrInvalidTopic
		}
	case TopicTypeWheel, TopicTypeDiscussion:
		if input.MeetingID == "" {
			return nil, ErrInvalidTopic
		}
		var meetingChapterID string
		err := s.db.QueryRow(ctx, `SELECT chapter_id FROM meetings WHERE id = $1`, input.MeetingID).Scan(&meetingChapterID)
		if err != nil {
			return nil, fmt.Errorf("TopicService.Create: find meeting: %w", err)
		}
		ok, err := db.IsMember(ctx, s.db, meetingChapterID, userID)
		if err != nil {
			return nil, fmt.Errorf("TopicService.Create: %w", err)
		}
		if !ok {
			return nil, db.ErrNotMember
		}
		chapterID, meetingID = &meetingChapterID, &input.MeetingID
	default:
		return nil, ErrInvalidTopic
	}

	topicID, err := crypto.GenerateID()
	if err != nil {
		return nil, fmt.Errorf("TopicService.Create: generate topic ID: %w", err)
	}

	var t Topic
	err = scanTopic(s.db.QueryRow(ctx, `
		INSERT INTO topics (id, type, owner_id, chapter_id, meeting_id, encrypted_blob, nonce, status)
		VALUES ($1, $2, $3, $4, $5, $6, $7, 'PENDING')
		RETURNING `+topicColumns,
		topicID, topicType, userID, chapterID, meetingID, input.EncryptedBlob, input.Nonce), &t)
	if err != nil {
		return nil, fmt.Errorf("TopicService.Create: insert topic: %w", err)
	}

	return &t, nil
}

// ListPersonal returns the caller's own PERSONAL topics. Their content is
// encrypted with the caller's userKey, so only the caller can read it.
func (s *TopicService) ListPersonal(ctx context.Context, userID string) ([]*Topic, error) {
	rows, err := s.db.Query(ctx, `
		SELECT `+topicColumns+`
		FROM topics
		WHERE owner_id = $1 AND type = 'PERSONAL'
	`, userID)
	if err != nil {
		return nil, fmt.Errorf("TopicService.ListPersonal: query: %w", err)
	}
	defer rows.Close()

	topics := []*Topic{}
	for rows.Next() {
		var t Topic
		if err := scanTopic(rows, &t); err != nil {
			return nil, fmt.Errorf("TopicService.ListPersonal: scan: %w", err)
		}
		topics = append(topics, &t)
	}
	return topics, nil
}

func (s *TopicService) UpdateStatus(ctx context.Context, topicID string, status string, userID string) error {
	if err := s.authorize(ctx, topicID, topicOpSetStatus, userID); err != nil {
		return fmt.Errorf("TopicService.UpdateStatus: %w", err)
	}

	_, err := s.db.Exec(ctx, `
		UPDATE topics
		SET status = $1
		WHERE id = $2
	`, status, topicID)
	if err != nil {
		return fmt.Errorf("TopicService.UpdateStatus: %w", err)
	}
	return nil
}

func (s *TopicService) UpdateEncrypted(ctx context.Context, topicID string, encryptedBlob []byte, nonce []byte, userID string) error {
	if err := s.authorize(ctx, topicID, topicOpEdit, userID); err != nil {
		return fmt.Errorf("TopicService.UpdateEncrypted: %w", err)
	}

	_, err := s.db.Exec(ctx, `
		UPDATE topics
		SET encrypted_blob = $1, nonce = $2
		WHERE id = $3
	`, encryptedBlob, nonce, topicID)
	if err != nil {
		return fmt.Errorf("TopicService.UpdateEncrypted: %w", err)
	}
	return nil
}

func (s *TopicService) Delete(ctx context.Context, topicID string, userID string) error {
	if err := s.authorize(ctx, topicID, topicOpDelete, userID); err != nil {
		return fmt.Errorf("TopicService.Delete: %w", err)
	}

	_, err := s.db.Exec(ctx, `DELETE FROM topics WHERE id = $1`, topicID)
	if err != nil {
		return fmt.Errorf("TopicService.Delete: delete topic: %w", err)
	}

	return nil
}
