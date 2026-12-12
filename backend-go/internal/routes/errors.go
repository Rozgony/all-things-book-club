package routes

import (
	"errors"
	"fmt"
	"log"
	"net/http"

	"github.com/jackc/pgx/v5"

	"github.com/all-things-book-club/internal/db"
	"github.com/all-things-book-club/internal/services"
)

var ErrBadRequest = errors.New("bad request")

func badRequest(err error) error {
	return fmt.Errorf("%w: %w", ErrBadRequest, err)
}

func handleError(w http.ResponseWriter, err error) {
	log.Printf("handleError %+v", err)
	switch {
	case errors.Is(err, ErrBadRequest):
		http.Error(w, `{"error":"invalid request body"}`, http.StatusBadRequest)
	case errors.Is(err, pgx.ErrNoRows):
		http.Error(w, `{"error":"not found"}`, http.StatusNotFound)
	case errors.Is(err, db.ErrNotMember), errors.Is(err, db.ErrNotOwner):
		http.Error(w, `{"error":"forbidden"}`, http.StatusForbidden)
	case errors.Is(err, services.ErrCannotDemoteOwner):
		http.Error(w, `{"error":"the chapter owner cannot be demoted"}`, http.StatusForbidden)
	case errors.Is(err, services.ErrCannotRemoveOwner):
		http.Error(w, `{"error":"the chapter owner cannot be removed"}`, http.StatusForbidden)
	case errors.Is(err, services.ErrOwnerCannotLeave):
		http.Error(w, `{"error":"the chapter owner cannot leave the chapter"}`, http.StatusForbidden)
	case errors.Is(err, services.ErrNotTopicOwner):
		http.Error(w, `{"error":"only the topic's owner can remove it"}`, http.StatusForbidden)
	case errors.Is(err, services.ErrInvalidTopic):
		http.Error(w, `{"error":"invalid topic"}`, http.StatusBadRequest)
	case errors.Is(err, services.ErrRecurringRuleExists):
		http.Error(w, `{"error":"chapter already has an active recurring rule"}`, http.StatusConflict)
	default:
		http.Error(w, `{"error":"internal server error"}`, http.StatusInternalServerError)
	}
}
