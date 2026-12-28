package main

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"time"
)

// One occurrence is one invoice, never a recurring template. No command in
// this protocol posts money. Both charges and refunds must already be settled.
type billCommand struct {
	User      string `json:"user_id"`
	Account   string `json:"account_id"`
	Bill      string `json:"occurrence"`
	Unit      string `json:"currency"`
	Action    string `json:"action"`
	Operation string `json:"operation,omitempty"`
	Expected  *int   `json:"expected,omitempty"`
	Cents     int64  `json:"cents,omitempty"`
	Posting   string `json:"posting,omitempty"`
	Posted    int64  `json:"posted,omitempty"`
	Target    string `json:"target,omitempty"`
	DueOn     string `json:"due_on,omitempty"`
}

func (c billCommand) valid() bool {
	if !uuid.MatchString(c.User) || !uuid.MatchString(c.Account) || !uuid.MatchString(c.Bill) || (c.Unit != "CAD" && c.Unit != "USD") || !safeCents(c.Cents) || !safeCents(c.Posted) || c.Cents < 0 {
		return false
	}
	noPosting := c.Posting == "" && c.Posted == 0
	if c.Action == "read" {
		return c.Operation == "" && c.Expected == nil && c.Cents == 0 && noPosting && c.Target == "" && c.DueOn == ""
	}
	if !uuid.MatchString(c.Operation) || c.Expected == nil || *c.Expected < 0 {
		return false
	}
	if c.Action == "open" {
		d, err := time.Parse(time.DateOnly, c.DueOn)
		return err == nil && d.Year() > 0 && *c.Expected == 0 && noPosting && c.Cents > 0 && c.Target == ""
	}
	if c.DueOn != "" || *c.Expected == 0 {
		return false
	}
	switch c.Action {
	case "adjust":
		return noPosting && c.Target == ""
	case "reverse":
		return uuid.MatchString(c.Target) && noPosting && c.Cents == 0
	case "allocate":
		return uuid.MatchString(c.Posting) && c.Cents > 0 && c.Posted <= -c.Cents && c.Target == ""
	case "refund":
		return uuid.MatchString(c.Posting) && c.Cents > 0 && c.Posted >= c.Cents && uuid.MatchString(c.Target)
	}
	return false
}

type billReceipt struct {
	Revision int   `json:"revision"`
	Due      int64 `json:"due"`
	Unpaid   int64 `json:"unpaid"`
}
type billEntry struct {
	billReceipt
	Operation string    `json:"operation"`
	Action    string    `json:"action"`
	Cents     int64     `json:"cents"`
	Posting   string    `json:"posting,omitempty"`
	Target    string    `json:"target,omitempty"`
	When      time.Time `json:"at"`
	Changed   bool      `json:"posting_changed,omitempty"`
}
type billSnapshot struct {
	billReceipt
	DueOn       string      `json:"due_on"`
	History     []billEntry `json:"history"`
	NeedsReview bool        `json:"needs_review"`
}

var errBillConflict = errors.New("bill review changed")
var errBillAmount = errors.New("allocation exceeds remaining amount")

// Lock the account, not only the occurrence. One debit can fund two invoices.
// READ COMMITTED gives the later transaction a fresh view after the lock.
// A read takes a shared lock so even a first edit cannot race its history.
func (c billCommand) apply(ctx context.Context, db *sql.DB) (any, error) {
	tx, err := db.BeginTx(ctx, &sql.TxOptions{Isolation: sql.LevelReadCommitted})
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	lock := " FOR UPDATE"
	if c.Action == "read" {
		lock = " FOR SHARE"
	}
	var unit string
	err = tx.QueryRowContext(ctx, "SELECT currency FROM accounts WHERE user_id=$1 AND id=$2 AND active"+lock, c.User, c.Account).Scan(&unit)
	if err != nil {
		return nil, err
	}
	if unit != c.Unit {
		return nil, errBillConflict
	}
	raw, err := json.Marshal(c)
	if err != nil {
		return nil, err
	}
	if c.Action != "read" {
		var found billReceipt
		var same bool
		err = tx.QueryRowContext(ctx, `SELECT request=$4::jsonb,revision,due,unpaid FROM bill_events
 WHERE user_id=$1 AND account_id=$2 AND operation=$3`, c.User, c.Account, c.Operation, string(raw)).Scan(&same, &found.Revision, &found.Due, &found.Unpaid)
		if err == nil {
			if !same {
				return nil, errBillConflict
			}
			// Retries return the original receipt even if later edits exist.
			return found, nil
		}
		if !errors.Is(err, sql.ErrNoRows) {
			return nil, err
		}
	}
	state, err := c.load(ctx, tx)
	if err != nil {
		return nil, err
	}
	if c.Action == "read" {
		return state, nil
	}
	if *c.Expected != state.Revision || state.NeedsReview && c.Action != "reverse" && !(c.Action == "adjust" && c.Cents > state.Due) {
		return nil, errBillConflict
	}
	if c.Posting != "" {
		if err := c.checkPosting(ctx, tx); err != nil {
			return nil, err
		}
	}
	result, err := state.next(c)
	if err != nil {
		return nil, err
	}
	_, err = tx.ExecContext(ctx, `INSERT INTO bill_events
 (user_id,account_id,occurrence,revision,operation,action,unit,posting,target,request,due,unpaid)
 VALUES($1,$2,$3,$4,$5,$6,$7,NULLIF($8,'')::uuid,NULLIF($9,'')::uuid,$10::jsonb,$11,$12)`,
		c.User, c.Account, c.Bill, result.Revision, c.Operation, c.Action, c.Unit, c.Posting, c.Target, string(raw), result.Due, result.Unpaid)
	if err != nil {
		return nil, err
	}
	return result, tx.Commit()
}

func (c billCommand) load(ctx context.Context, tx *sql.Tx) (billSnapshot, error) {
	var s billSnapshot
	s.History = []billEntry{}
	rows, err := tx.QueryContext(ctx, `SELECT e.revision,e.due,e.unpaid,e.created_at,e.request,e.unit,
 e.posting IS NOT NULL AND (t.id IS NULL OR t.removed_at IS NOT NULL OR t.pending OR
 t.currency<>e.unit OR t.amount*100<>(e.request->>'posted')::numeric)
 FROM bill_events e LEFT JOIN transactions t ON t.user_id=e.user_id AND t.account_id=e.account_id AND t.id=e.posting
 WHERE e.user_id=$1 AND e.account_id=$2 AND e.occurrence=$3 ORDER BY e.revision`, c.User, c.Account, c.Bill)
	if err != nil {
		return s, err
	}
	defer rows.Close()
	for rows.Next() {
		var event billEntry
		var raw []byte
		var unit string
		if err := rows.Scan(&event.Revision, &event.Due, &event.Unpaid, &event.When, &raw, &unit, &event.Changed); err != nil {
			return s, err
		}
		if unit != c.Unit {
			return s, errBillConflict
		}
		var old billCommand
		if err := json.Unmarshal(raw, &old); err != nil {
			return s, err
		}
		if event.Revision == 1 {
			s.DueOn = old.DueOn
		}
		event.Operation, event.Action, event.Cents, event.Posting, event.Target = old.Operation, old.Action, old.Cents, old.Posting, old.Target
		s.History = append(s.History, event)
		s.billReceipt = event.billReceipt
	}
	for _, e := range s.active() {
		s.NeedsReview = s.NeedsReview || e.Changed
	}
	return s, rows.Err()
}
func (s billSnapshot) active() map[string]billEntry {
	a := map[string]billEntry{}
	for _, event := range s.History {
		if event.Action == "reverse" {
			delete(a, event.Target)
		} else {
			a[event.Operation] = event
		}
	}
	return a
}
func (c billCommand) checkPosting(ctx context.Context, tx *sql.Tx) error {
	var live bool
	err := tx.QueryRowContext(ctx, `SELECT amount*100=$4::numeric AND currency=$5 AND NOT pending AND removed_at IS NULL
 FROM transactions WHERE user_id=$1 AND account_id=$2 AND id=$3 FOR SHARE`,
		c.User, c.Account, c.Posting, c.Posted, c.Unit).Scan(&live)
	if err != nil {
		return err
	}
	if !live {
		return errBillConflict
	}
	var available bool
	err = tx.QueryRowContext(ctx, `SELECT COALESCE(sum((e.request->>'cents')::numeric),0)+$4::numeric<=abs($5::numeric)
 AND coalesce(bool_and((e.request->>'posted')::numeric=$5::numeric),true)
 FROM bill_events e WHERE e.user_id=$1 AND e.account_id=$2 AND e.posting=$3
 AND NOT EXISTS (SELECT 1 FROM bill_events r WHERE r.user_id=e.user_id AND r.account_id=e.account_id
 AND r.action='reverse' AND r.target=e.operation)`, c.User, c.Account, c.Posting, c.Cents, c.Posted).Scan(&available)
	if err != nil {
		return err
	}
	if !available {
		return errBillAmount
	}
	return nil
}
func (s billSnapshot) next(c billCommand) (billReceipt, error) {
	out := s.billReceipt
	out.Revision++
	active := s.active()
	target := active[c.Target]
	switch c.Action {
	case "open", "adjust":
		out.Unpaid += c.Cents - out.Due
		out.Due = c.Cents
	case "allocate":
		out.Unpaid -= c.Cents
	case "refund", "reverse":
		if target.Action != "allocate" && target.Action != "refund" {
			return out, errBillConflict
		}
		var refunded int64
		for _, e := range active {
			if e.Action == "refund" && e.Target == c.Target {
				refunded += e.Cents
			}
		}
		if c.Action == "refund" {
			if target.Action != "allocate" || c.Cents > target.Cents-refunded {
				return out, errBillAmount
			}
			out.Unpaid += c.Cents
		} else {
			if refunded > 0 {
				return out, errBillConflict
			}
			if target.Action == "refund" {
				out.Unpaid -= target.Cents
			} else {
				out.Unpaid += target.Cents
			}
		}
	default:
		return out, errBillConflict
	}
	if out.Unpaid < 0 || out.Unpaid > out.Due {
		return out, errBillAmount
	}
	return out, nil
}

func bills(db *sql.DB) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var c billCommand
		dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, 2048))
		dec.DisallowUnknownFields()
		if dec.Decode(&c) != nil || dec.Decode(new(any)) != io.EOF || !c.valid() {
			http.Error(w, "invalid review", 400)
			return
		}
		ctx, cancel := context.WithTimeout(r.Context(), 5*time.Second)
		defer cancel()
		receipt, err := c.apply(ctx, db)
		switch {
		case errors.Is(err, sql.ErrNoRows):
			http.Error(w, "record not found", 404)
		case errors.Is(err, errBillConflict):
			http.Error(w, "refresh review", 409)
		case errors.Is(err, errBillAmount):
			http.Error(w, "check remaining amount", 422)
		case err != nil:
			http.Error(w, "review unavailable", 503)
		default:
			w.Header().Set("Content-Type", "application/json")
			json.NewEncoder(w).Encode(receipt)
		}
	}
}
