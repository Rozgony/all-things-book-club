package services

import (
	"context"
	"errors"
	"fmt"

	"github.com/all-things-book-club/internal/crypto"
	"github.com/all-things-book-club/internal/db"
	"github.com/jackc/pgx/v5/pgxpool"
)

var ErrCannotDemoteOwner = errors.New("the chapter owner cannot be demoted")
var ErrCannotRemoveOwner = errors.New("the chapter owner cannot be removed")

type MemberService struct {
	db *pgxpool.Pool
}

// NewMemberService constructs a MemberService.
// This pattern (New<Thing>) is Go's convention for constructors.
func NewMemberService(db *pgxpool.Pool) *MemberService {
	return &MemberService{db: db}
}

type ChapterMemberRole string

const (
	RoleAdmin  ChapterMemberRole = "ADMIN"
	RoleMember ChapterMemberRole = "MEMBER"
)

// MemberInput is the data the client sends when creating a member.
// The server stores name plaintext, and the encrypted blob opaquely.
type MemberInput struct {
	EncryptedBlob []byte            `json:"encryptedBlob"`
	Nonce         []byte            `json:"nonce"`
	UserId        string            `json:"userId"`
	ChapterId     string            `json:"chapterId"`
	Role          ChapterMemberRole `json:"role"`
	// EncryptedChapterKey is the chapter's symmetric key, wrapped with this member's userKey.
	// Only this member can unwrap it using their userKey (never sent to the server).
	EncryptedChapterKey []byte `json:"encryptedChapterKey"`
	KeyNonce            []byte `json:"keyNonce"`
}

type ChapterMember struct {
	ID                  string            `json:"id"`
	UserId              string            `json:"userId"`
	ChapterId           string            `json:"chapterId"`
	Role                ChapterMemberRole `json:"role"`
	EncryptedChapterKey []byte            `json:"encryptedChapterKey"`
	KeyNonce            []byte            `json:"keyNonce"`
	EncryptedBlob       []byte            `json:"encryptedBlob"`
	Nonce               []byte            `json:"nonce"`
}

func (s *MemberService) Create(ctx context.Context, input MemberInput) (*ChapterMember, error) {
	memberID, err := crypto.GenerateID()
	if err != nil {
		return nil, fmt.Errorf("MemberService.Create: generate member ID: %w", err)
	}

	var cm ChapterMember
	err = s.db.QueryRow(ctx, `
		INSERT INTO chapter_members 
			(id, user_id, chapter_id, role, encrypted_blob, nonce, encrypted_chapter_key, key_nonce)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
		RETURNING id, user_id, chapter_id, role
	`, memberID, input.UserId, input.ChapterId, input.Role, input.EncryptedBlob, input.Nonce, input.EncryptedChapterKey, input.KeyNonce).
		Scan(&cm.ID, &cm.UserId, &cm.ChapterId, &cm.Role)
	if err != nil {
		return nil, fmt.Errorf("MemberService.Create: insert member: %w", err)
	}

	return &cm, nil
}

// MakeAdmin promotes a chapter member to ADMIN. Only an existing admin of
// the member's chapter can do this.
func (s *MemberService) MakeAdmin(ctx context.Context, memberID string, requesterID string) (*ChapterMember, error) {
	// The admin check and the promotion run in one transaction, with the
	// requester's membership row locked, so a concurrent demotion or removal
	// can't land between them.
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return nil, fmt.Errorf("MemberService.MakeAdmin: begin tx: %w", err)
	}
	defer tx.Rollback(ctx) // no-op once Commit succeeds

	var chapterID string
	err = tx.QueryRow(ctx, `SELECT chapter_id FROM chapter_members WHERE id = $1`, memberID).Scan(&chapterID)
	if err != nil {
		return nil, fmt.Errorf("MemberService.MakeAdmin: find member: %w", err)
	}

	ok, err := db.LockAdmin(ctx, tx, chapterID, requesterID)
	if err != nil {
		return nil, fmt.Errorf("MemberService.MakeAdmin: %w", err)
	}
	if !ok {
		return nil, db.ErrNotMember
	}

	var cm ChapterMember
	err = tx.QueryRow(ctx, `
		UPDATE chapter_members
		SET role = $1
		WHERE id = $2
		RETURNING id, user_id, chapter_id, role
	`, RoleAdmin, memberID).
		Scan(&cm.ID, &cm.UserId, &cm.ChapterId, &cm.Role)
	if err != nil {
		return nil, fmt.Errorf("MemberService.MakeAdmin: update role: %w", err)
	}

	if err := tx.Commit(ctx); err != nil {
		return nil, fmt.Errorf("MemberService.MakeAdmin: commit: %w", err)
	}
	return &cm, nil
}

// RemoveAdmin demotes a chapter member to MEMBER. Only the chapter owner (the
// creator) can do this, and the owner's own admin role is never removed.
func (s *MemberService) RemoveAdmin(ctx context.Context, memberID string, requesterID string) (*ChapterMember, error) {
	var memberUserID, creatorID string
	err := s.db.QueryRow(ctx, `
		SELECT cm.user_id, c.creator_id
		FROM chapter_members cm
		JOIN chapters c ON c.id = cm.chapter_id
		WHERE cm.id = $1
	`, memberID).Scan(&memberUserID, &creatorID)
	if err != nil {
		return nil, fmt.Errorf("MemberService.RemoveAdmin: find member: %w", err)
	}

	if requesterID != creatorID {
		return nil, db.ErrNotOwner
	}
	if memberUserID == creatorID {
		return nil, ErrCannotDemoteOwner
	}

	var cm ChapterMember
	err = s.db.QueryRow(ctx, `
		UPDATE chapter_members
		SET role = $1
		WHERE id = $2
		RETURNING id, user_id, chapter_id, role
	`, RoleMember, memberID).
		Scan(&cm.ID, &cm.UserId, &cm.ChapterId, &cm.Role)
	if err != nil {
		return nil, fmt.Errorf("MemberService.RemoveAdmin: update role: %w", err)
	}
	return &cm, nil
}

// Remove deletes a member's chapter membership. The owner can remove anyone
// except themselves. Other admins can only remove regular members. The
// chapter key is not rotated here; see documentation/release-plan.md item 10.
func (s *MemberService) Remove(ctx context.Context, memberID string, requesterID string) error {
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return fmt.Errorf("MemberService.Remove: begin tx: %w", err)
	}
	defer tx.Rollback(ctx) // no-op once Commit succeeds

	var chapterID, memberUserID, creatorID string
	var memberRole ChapterMemberRole
	err = tx.QueryRow(ctx, `
		SELECT cm.chapter_id, cm.user_id, cm.role, c.creator_id
		FROM chapter_members cm
		JOIN chapters c ON c.id = cm.chapter_id
		WHERE cm.id = $1
		FOR UPDATE OF cm
	`, memberID).Scan(&chapterID, &memberUserID, &memberRole, &creatorID)
	if err != nil {
		return fmt.Errorf("MemberService.Remove: find member: %w", err)
	}

	if memberUserID == creatorID {
		return ErrCannotRemoveOwner
	}
	if requesterID != creatorID {
		ok, err := db.LockAdmin(ctx, tx, chapterID, requesterID)
		if err != nil {
			return fmt.Errorf("MemberService.Remove: %w", err)
		}
		if !ok {
			return db.ErrNotMember
		}
		if memberRole == RoleAdmin {
			return db.ErrNotOwner
		}
	}

	_, err = tx.Exec(ctx, `DELETE FROM chapter_members WHERE id = $1`, memberID)
	if err != nil {
		return fmt.Errorf("MemberService.Remove: delete member: %w", err)
	}

	if err := tx.Commit(ctx); err != nil {
		return fmt.Errorf("MemberService.Remove: commit: %w", err)
	}
	return nil
}

// UpdateEncryptedBlob updates the member's encrypted name blob.
// Only the member themselves (matching userID) can update their own blob.
func (s *MemberService) UpdateEncryptedBlob(ctx context.Context, memberID string, encryptedBlob []byte, nonce []byte, userID string) (*ChapterMember, error) {
	var cm ChapterMember
	err := s.db.QueryRow(ctx, `
		UPDATE chapter_members
		SET encrypted_blob = $1, nonce = $2
		WHERE id = $3 AND user_id = $4
		RETURNING id, user_id, chapter_id, role, encrypted_chapter_key, key_nonce, encrypted_blob, nonce
	`, encryptedBlob, nonce, memberID, userID).
		Scan(&cm.ID, &cm.UserId, &cm.ChapterId, &cm.Role, &cm.EncryptedChapterKey, &cm.KeyNonce, &cm.EncryptedBlob, &cm.Nonce)
	if err != nil {
		return nil, fmt.Errorf("MemberService.UpdateEncryptedBlob: %w", err)
	}
	return &cm, nil
}
