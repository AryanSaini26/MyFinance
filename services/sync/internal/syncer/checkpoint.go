package syncer

import (
	"context"
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"encoding/json"
	"errors"
)

// Replaying retained pages through Collect preserves the same pagination,
// retry and cycle checks as a fresh import. Each page is bound to its
// original connection, committed cursor, input cursor and ordinal.
type pageBatch struct {
	seen                         map[string]bool
	s                            *Service
	item, user, encrypted, start string
	fence                        int64
	box                          cipher.AEAD
	saved                        [][]byte
	number                       int
}

func (s *Service) resumePages(ctx context.Context, item, user, encrypted, start string, fence int64) (*pageBatch, error) {
	block, e := aes.NewCipher(s.Key)
	if e != nil {
		return nil, e
	}
	box, e := cipher.NewGCM(block)
	if e != nil {
		return nil, e
	}
	b := &pageBatch{s: s, item: item, user: user, encrypted: encrypted, start: start, fence: fence, box: box}
	rows, e := s.DB.QueryContext(ctx, `SELECT page_number,payload,staged_at>now()-interval '1 hour'
 FROM sync_checkpoints WHERE item_id=$1 ORDER BY page_number`, item)
	if e != nil {
		return nil, e
	}
	defer rows.Close()
	retained := 0
	for rows.Next() {
		var n int
		var payload []byte
		var fresh bool
		if e = rows.Scan(&n, &payload, &fresh); e != nil {
			return nil, e
		}
		if n != len(b.saved)+1 || !fresh {
			rows.Close()
			return b, b.reset(ctx)
		}
		retained += len(payload)
		if retained > maxBatchBytes || len(b.saved) >= 99 {
			return nil, ErrBatchLimit
		}
		b.saved = append(b.saved, payload)
	}
	return b, rows.Err()
}

const lockBatch = `WITH owner AS (SELECT s.item_id FROM sync_state s JOIN plaid_items i ON i.id=s.item_id
 WHERE s.item_id=$1 AND i.user_id=$2 AND i.status='active' AND i.access_token_encrypted=$3
 AND s.cursor=$4 AND s.fence=$5 AND s.lease_until>clock_timestamp() FOR UPDATE OF i,s) `

func (b *pageBatch) reset(ctx context.Context) error {
	_, e := b.s.DB.ExecContext(ctx, lockBatch+`DELETE FROM sync_checkpoints c USING owner o WHERE c.item_id=o.item_id`, b.item, b.user, b.encrypted, b.start, b.fence)
	b.seen = nil
	b.number = 0
	b.saved = nil
	return e
}
func (b *pageBatch) Fetch(ctx context.Context, token, cursor string) (Page, error) {
	if b.seen == nil {
		b.seen = map[string]bool{}
	}
	b.seen[cursor] = true
	aad, e := json.Marshal([]any{"bank-page-v1", b.user, b.item, b.encrypted, b.start, cursor, b.number + 1})
	if e != nil {
		return Page{}, e
	}
	size := b.box.NonceSize()
	if b.number < len(b.saved) {
		var p Page
		raw := b.saved[b.number]
		b.saved[b.number] = nil
		if len(raw) > size {
			plain, err := b.box.Open(nil, raw[:size], raw[size:], aad)
			if err == nil && json.Unmarshal(plain, &p) == nil && p.HasMore && p.NextCursor != "" {
				b.number++
				return p, nil
			}
		}
		if e = b.reset(ctx); e != nil {
			return Page{}, e
		}
		return Page{}, &APIError{Code: MutationCode}
	}
	p, e := b.s.Provider.Fetch(ctx, token, cursor)
	if e != nil {
		var api *APIError
		if errors.As(e, &api) && api.Throttled && b.s.Pressure != nil {
			b.s.Pressure.throttled()
		}
		if api != nil && api.Code == MutationCode {
			if err := b.reset(ctx); err != nil {
				return Page{}, err
			}
		}
		return Page{}, e
	}
	if !p.HasMore {
		return p, nil
	}
	if b.number >= 99 || p.NextCursor == "" || b.seen[p.NextCursor] {
		if err := b.reset(ctx); err != nil {
			return Page{}, err
		}
		return Page{}, errors.New("invalid pagination sequence")
	}
	body, e := json.Marshal(p)
	if e != nil {
		return Page{}, e
	}
	nonce := make([]byte, size)
	if _, e = rand.Read(nonce); e != nil {
		return Page{}, e
	}
	sealed := b.box.Seal(nonce, nonce, body, aad)
	res, e := b.s.DB.ExecContext(ctx, lockBatch+`INSERT INTO sync_checkpoints(item_id,page_number,payload) SELECT item_id,$6,$7 FROM owner`, b.item, b.user, b.encrypted, b.start, b.fence, b.number+1, sealed)
	if e != nil {
		return Page{}, e
	}
	n, e := res.RowsAffected()
	if e != nil {
		return Page{}, e
	}
	if n != 1 {
		return Page{}, ErrBusy
	}
	b.number++
	return p, nil
}
