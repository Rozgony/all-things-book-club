package routes

import (
	"encoding/json"
	"errors"
	"net/http"

	"github.com/all-things-book-club/internal/middleware"
	"github.com/all-things-book-club/internal/services"
)

type UserHandler struct {
	users *services.UserService
}

func NewUserHandler(s *services.UserService) *UserHandler {
	return &UserHandler{users: s}
}

func (h *UserHandler) GetSalt(w http.ResponseWriter, r *http.Request) {
	userID := middleware.UserIDFromContext(r.Context())

	salt, err := h.users.GetOrCreateSalt(r.Context(), userID)
	if err != nil {
		handleError(w, err)
		return
	}

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]string{"salt": salt})
}

func (h *UserHandler) GetByID(w http.ResponseWriter, r *http.Request) {
	userID := middleware.UserIDFromContext(r.Context())

	user, err := h.users.GetByID(r.Context(), userID)
	if err != nil {
		handleError(w, err)
		return
	}

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(user)
}

func (h *UserHandler) Update(w http.ResponseWriter, r *http.Request) {
	var input services.UserInput

	err := json.NewDecoder(r.Body).Decode(&input)
	if err != nil {
		handleError(w, badRequest(err))
		return
	}

	userID := middleware.UserIDFromContext(r.Context())

	user, err := h.users.Update(r.Context(), input, userID)
	if err != nil {
		handleError(w, err)
		return
	}

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(user)
}

func (h *UserHandler) UpdateThemes(w http.ResponseWriter, r *http.Request) {
	var input services.UserThemesInput

	if err := json.NewDecoder(r.Body).Decode(&input); err != nil {
		handleError(w, badRequest(err))
		return
	}
	if len(input.EncryptedBlob) == 0 || len(input.Nonce) == 0 {
		handleError(w, badRequest(errors.New("encryptedBlob and nonce are required")))
		return
	}

	userID := middleware.UserIDFromContext(r.Context())

	user, err := h.users.UpdateThemes(r.Context(), input, userID)
	if err != nil {
		handleError(w, err)
		return
	}

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(user)
}

func (h *UserHandler) Delete(w http.ResponseWriter, r *http.Request) {
	userID := middleware.UserIDFromContext(r.Context())

	err := h.users.Delete(r.Context(), userID)
	if err != nil {
		handleError(w, err)
		return
	}

	w.WriteHeader(http.StatusNoContent)
}
