package cashflow

import (
	"context"
	"encoding/json"
	"os/exec"
	"testing"
	"time"
)

// Recompute every daily low and close with integer cents independent of the
// browser's sorted event stream. The stochastic risk engine is not involved.
func TestBrowserScenarios(t *testing.T) {
	node, err := exec.LookPath("node")
	if err != nil {
		t.Skip("cross-language check requires Node")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	out, err := exec.CommandContext(ctx, node, "../../../../verification/practice/scripts/test-scenario.mjs", "--vectors").CombinedOutput()
	if err != nil {
		t.Fatalf("scenario vectors: %v %.500s", err, out)
	}
	var cases []struct {
		Base struct {
			Start   string
			Opening int64
			Events  []struct {
				Label, Date string
				Amount      int64
			}
		}
		Settings struct {
			Delay               int
			Rate, Extra, Buffer int64
			Cut, Rent           bool
			When, Holiday       string
		}
		Result struct {
			Days []struct {
				Date             string
				Minimum, Balance int64
			}
			Low, Below, Balance int64
			First               string
		}
	}
	if err := json.Unmarshal(out, &cases); err != nil || len(cases) < 6 {
		t.Fatalf("invalid vectors: %v", err)
	}
	for i, c := range cases {
		s := c.Settings
		debits, credits := map[string]int64{s.When: -s.Extra}, map[string]int64{}
		for _, e := range c.Base.Events {
			amount, date := e.Amount, e.Date
			switch e.Label {
			case "Paycheque", "USD transfer":
				day, err := time.Parse(time.DateOnly, date)
				if err != nil {
					t.Fatal(err)
				}
				for n := s.Delay; n > 0; {
					day = day.AddDate(0, 0, 1)
					date = day.Format(time.DateOnly)
					if day.Weekday() != time.Saturday && day.Weekday() != time.Sunday && date != s.Holiday {
						n--
					}
				}
				if e.Label == "USD transfer" {
					amount = s.Rate*1000 - 1000
				} else if s.Cut {
					amount -= (amount + 2) / 5
				}
			case "Rent":
				if s.Rent {
					amount -= 25000
				}
			}
			if amount < 0 {
				debits[date] += amount
			} else {
				credits[date] += amount
			}
		}
		at, err := time.Parse(time.DateOnly, c.Base.Start)
		if err != nil || len(c.Result.Days) != 90 {
			t.Fatalf("invalid horizon in case %d", i)
		}
		cash, low, below, first := c.Base.Opening, c.Base.Opening, int64(0), ""
		for _, want := range c.Result.Days {
			day := at.Format(time.DateOnly)
			minimum := cash + debits[day]
			if minimum < 0 && first == "" {
				first = day
			}
			if minimum < s.Buffer {
				below++
			}
			low = min(low, minimum)
			cash = minimum + credits[day]
			if want.Date != day || want.Minimum != minimum || want.Balance != cash {
				t.Fatalf("case %d, %s: expected low %d and close %d, got %+v", i, day, minimum, cash, want)
			}
			at = at.AddDate(0, 0, 1)
		}
		if low != c.Result.Low || below != c.Result.Below || first != c.Result.First || cash != c.Result.Balance {
			t.Fatalf("summary mismatch for case %d", i)
		}
	}
}
