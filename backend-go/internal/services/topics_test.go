package services

import (
	"errors"
	"testing"

	"github.com/all-things-book-club/internal/db"
)

func strPtr(s string) *string { return &s }

func TestAuthorizeTopic(t *testing.T) {
	const me = "user-me"
	const other = "user-other"

	tests := []struct {
		name     string
		topic    topicRow
		op       topicOp
		isMember bool
		want     error
	}{
		// PERSONAL: owner only, no status
		{"personal: owner edits", topicRow{Type: TopicTypePersonal, OwnerID: strPtr(me)}, topicOpEdit, false, nil},
		{"personal: owner deletes", topicRow{Type: TopicTypePersonal, OwnerID: strPtr(me)}, topicOpDelete, false, nil},
		{"personal: other user cannot edit", topicRow{Type: TopicTypePersonal, OwnerID: strPtr(other)}, topicOpEdit, false, db.ErrNotMember},
		{"personal: other user cannot delete", topicRow{Type: TopicTypePersonal, OwnerID: strPtr(other)}, topicOpDelete, false, db.ErrNotMember},
		{"personal: status is invalid", topicRow{Type: TopicTypePersonal, OwnerID: strPtr(me)}, topicOpSetStatus, false, ErrInvalidTopic},

		// DISCUSSION: any member, no status
		{"discussion: member edits others' topic", topicRow{Type: TopicTypeDiscussion, OwnerID: strPtr(other)}, topicOpEdit, true, nil},
		{"discussion: member deletes others' topic", topicRow{Type: TopicTypeDiscussion, OwnerID: strPtr(other)}, topicOpDelete, true, nil},
		{"discussion: non-member cannot edit", topicRow{Type: TopicTypeDiscussion, OwnerID: strPtr(other)}, topicOpEdit, false, db.ErrNotMember},
		{"discussion: status is invalid", topicRow{Type: TopicTypeDiscussion, OwnerID: strPtr(me)}, topicOpSetStatus, true, ErrInvalidTopic},

		// WHEEL: members edit and set status, only the owner deletes
		{"wheel: member edits others' topic", topicRow{Type: TopicTypeWheel, OwnerID: strPtr(other)}, topicOpEdit, true, nil},
		{"wheel: member sets status on others' topic", topicRow{Type: TopicTypeWheel, OwnerID: strPtr(other)}, topicOpSetStatus, true, nil},
		{"wheel: owner deletes own topic", topicRow{Type: TopicTypeWheel, OwnerID: strPtr(me)}, topicOpDelete, true, nil},
		{"wheel: member cannot delete others' topic", topicRow{Type: TopicTypeWheel, OwnerID: strPtr(other)}, topicOpDelete, true, ErrNotTopicOwner},
		{"wheel: non-member cannot edit", topicRow{Type: TopicTypeWheel, OwnerID: strPtr(other)}, topicOpEdit, false, db.ErrNotMember},
		{"wheel: owner who left the chapter cannot delete", topicRow{Type: TopicTypeWheel, OwnerID: strPtr(me)}, topicOpDelete, false, db.ErrNotMember},
		{"wheel: legacy topic with no owner can be deleted by a member", topicRow{Type: TopicTypeWheel}, topicOpDelete, true, nil},
		{"wheel: legacy topic with no owner cannot be deleted by a non-member", topicRow{Type: TopicTypeWheel}, topicOpDelete, false, db.ErrNotMember},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got := authorizeTopic(tt.topic, tt.op, me, tt.isMember)
			if !errors.Is(got, tt.want) {
				t.Errorf("authorizeTopic() = %v, want %v", got, tt.want)
			}
		})
	}
}
