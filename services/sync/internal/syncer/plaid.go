package syncer

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"math/rand/v2"
	"net/http"
	"strconv"
	"strings"
	"time"
)

const MutationCode = "TRANSACTIONS_SYNC_MUTATION_DURING_PAGINATION"

type APIError struct {
	Code       string
	Retryable  bool
	Throttled  bool
	RetryAfter time.Duration
}

func (e *APIError) Error() string { return "Plaid request failed: " + e.Code }

type Account struct {
	ID       string  `json:"account_id"`
	Name     string  `json:"name"`
	Mask     *string `json:"mask"`
	Type     string  `json:"type"`
	Balances struct {
		Current  *json.Number `json:"current"`
		Currency string       `json:"iso_currency_code"`
	} `json:"balances"`
}
type Transaction struct {
	PendingID   string      `json:"pending_transaction_id"`
	ID          string      `json:"transaction_id"`
	AccountID   string      `json:"account_id"`
	Description string      `json:"name"`
	Amount      json.Number `json:"amount"`
	Currency    string      `json:"iso_currency_code"`
	Date        string      `json:"date"`
	Pending     bool        `json:"pending"`
}
type Removed struct {
	ID string `json:"transaction_id"`
}
type Page struct {
	Added      []Transaction `json:"added"`
	Modified   []Transaction `json:"modified"`
	Removed    []Removed     `json:"removed"`
	Accounts   []Account     `json:"accounts"`
	NextCursor string        `json:"next_cursor"`
	HasMore    bool          `json:"has_more"`
}
type Provider interface {
	Fetch(context.Context, string, string) (Page, error)
}
type Client struct {
	URL    string
	ID     string
	Secret string
	HTTP   *http.Client
}

func NewSandboxClient(id, secret string) *Client {
	return &Client{URL: "https://sandbox.plaid.com", ID: id, Secret: secret, HTTP: &http.Client{Timeout: 15 * time.Second}}
}
func (c *Client) Fetch(ctx context.Context, token, cursor string) (Page, error) {
	body := map[string]any{"client_id": c.ID, "secret": c.Secret, "access_token": token, "count": 500}
	if cursor != "" {
		body["cursor"] = cursor
	}
	payload, _ := json.Marshal(body)
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, c.URL+"/transactions/sync", bytes.NewReader(payload))
	if err != nil {
		return Page{}, err
	}
	req.Header.Set("Content-Type", "application/json")
	resp, err := c.HTTP.Do(req)
	if err != nil {
		return Page{}, &APIError{Code: "NETWORK", Retryable: true}
	}
	defer resp.Body.Close()
	data, err := io.ReadAll(io.LimitReader(resp.Body, 8*1024*1024+1))
	if err != nil || len(data) > 8*1024*1024 {
		return Page{}, errors.New("invalid Plaid response size")
	}
	if resp.StatusCode != http.StatusOK {
		var failure struct {
			Code string `json:"error_code"`
		}
		_ = json.Unmarshal(data, &failure)
		// Only codes, never request/response bodies, leave this boundary.
		return Page{}, &APIError{Code: failure.Code, Throttled: resp.StatusCode == http.StatusTooManyRequests, RetryAfter: retryDelay(resp.Header.Get("Retry-After"), time.Now()), Retryable: resp.StatusCode == 429 || resp.StatusCode >= 500 || failure.Code == "PRODUCT_NOT_READY"}
	}
	var page Page
	if err = json.Unmarshal(data, &page); err != nil {
		return Page{}, errors.New("invalid Plaid JSON")
	}
	if page.NextCursor == "" {
		return Page{}, errors.New("Plaid omitted next cursor")
	}
	return page, nil
}

func retryDelay(value string, now time.Time) time.Duration {
	value = strings.TrimSpace(value)
	if sec, e := strconv.ParseUint(value, 10, 63); e == nil {
		return time.Duration(min(sec, 86400)) * time.Second
	}
	if deadline, e := http.ParseTime(value); e == nil {
		return min(24*time.Hour, max(0, deadline.Sub(now)))
	}
	return 0
}

// Bound retained payloads and record counts separately. A compact JSON array
// with many empty records can have a much larger decoded representation.
const maxBatchBytes = 32 << 20
const maxBatchRecords = 100000

var ErrBatchLimit = errors.New("sync batch exceeds retention limit")

type batchBudget struct{ bytes, records int }

func (b *batchBudget) add(page Page) error {
	b.records += len(page.Accounts) + len(page.Added) + len(page.Modified) + len(page.Removed)
	if b.records > maxBatchRecords {
		return ErrBatchLimit
	}
	raw, err := json.Marshal(page)
	if err != nil {
		return err
	}
	b.bytes += len(raw)
	if b.bytes > maxBatchBytes {
		return ErrBatchLimit
	}
	return nil
}

type SleepFunc func(context.Context, time.Duration) error

func retryWait(attempt int, minimum time.Duration) time.Duration {
	// Full jitter across the exponential window, with Retry-After as a floor.
	return max(minimum, rand.N((100*time.Millisecond)<<attempt))
}

func sleep(ctx context.Context, d time.Duration) error {
	timer := time.NewTimer(d)
	defer timer.Stop()
	select {
	case <-ctx.Done():
		return ctx.Err()
	case <-timer.C:
		return nil
	}
}

// Collect buffers every page; a mutation discards the entire attempt and restarts at the persisted cursor.
func Collect(ctx context.Context, p Provider, token, start string, pause SleepFunc) ([]Page, string, error) {
	if pause == nil {
		pause = sleep
	}
	for restart := 0; ; restart++ {
		cursor := start
		pages := []Page{}
		var budget batchBudget
		seen := map[string]bool{start: true}
		var mutation *APIError
		for count := 0; count < 100; count++ {
			var page Page
			var err error
			for attempt := 0; attempt < 4; attempt++ {
				if err := ctx.Err(); err != nil {
					return nil, start, err
				}
				page, err = p.Fetch(ctx, token, cursor)
				if err == nil {
					break
				}
				var api *APIError
				if !errors.As(err, &api) || api.Code == MutationCode || !api.Retryable || attempt == 3 {
					break
				}
				// Defer long waits to the durable scheduler instead of holding a worker.
				if api.RetryAfter > 5*time.Second {
					break
				}
				if err = pause(ctx, retryWait(attempt, api.RetryAfter)); err != nil {
					return nil, start, err
				}
			}
			if err != nil {
				var api *APIError
				if errors.As(err, &api) && api.Code == MutationCode {
					mutation = api
					break
				}
				return nil, start, err
			}
			if page.NextCursor == "" {
				return nil, start, errors.New("empty cursor")
			}
			if err := budget.add(page); err != nil {
				return nil, start, err
			}
			pages = append(pages, page)
			if !page.HasMore {
				return pages, page.NextCursor, nil
			}
			if seen[page.NextCursor] {
				return nil, start, errors.New("pagination cursor cycle")
			}
			seen[page.NextCursor] = true
			cursor = page.NextCursor
		}
		if mutation == nil {
			return nil, start, errors.New("pagination exceeds 100 pages")
		}
		// A mutation invalidates the page sequence. Only retry the whole batch.
		if restart >= 2 || mutation.RetryAfter > 5*time.Second {
			return nil, start, &APIError{Code: MutationCode, Retryable: true, RetryAfter: mutation.RetryAfter}
		}
		if err := pause(ctx, retryWait(restart, mutation.RetryAfter)); err != nil {
			return nil, start, err
		}
	}
}
