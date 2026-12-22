package replay

import (
	"encoding/json"
	"os/exec"
	"testing"
)

func TestSnapshots(t *testing.T) {
	if _, err := exec.LookPath("python3"); err != nil {
		t.Skip("Python 3 required for independent model")
	}
	cmd := exec.Command("python3", "snapshots.py")
	out, err := cmd.StdoutPipe()
	if err != nil {
		t.Fatal(err)
	}
	if err = cmd.Start(); err != nil {
		t.Fatal(err)
	}
	defer out.Close()
	d := json.NewDecoder(out)
	for seed := 0; seed < 100; seed++ {
		var fixture struct {
			Events []Event
			Totals []int64
		}
		if err = d.Decode(&fixture); err != nil {
			t.Fatal(err)
		}
		if len(fixture.Totals) != 100 {
			t.Fatal("missing snapshots")
		}
		var first int64
		end := 0
		for i, want := range fixture.Totals {
			rev := int64(i + 1)
			for end < len(fixture.Events) && fixture.Events[end].Revision <= rev {
				end++
			}
			if first == 0 && want > 13000 {
				first = rev
			}
			x, e := Evaluate(Report{Currency: "CAD", Month: "2026-11", Category: "food", Limit: 13000}, rev, fixture.Events[:end])
			var total int64
			for _, g := range x.Groups {
				total += g.Delta
			}
			if e != nil || x.Revised != want || total != want || x.FirstFlip != first {
				t.Fatalf("seed=%d rev=%d got=%d grouped=%d first=%d want=%d first=%d err=%v", seed, rev, x.Revised, total, x.FirstFlip, want, first, e)
			}
		}
	}
	if err = cmd.Wait(); err != nil {
		t.Fatal(err)
	}
}
func TestLinked(t *testing.T) {
	r := Report{Month: "2026-11", Currency: "CAD", Limit: 100, Spent: 100}
	f := Fact{Currency: "CAD", Date: "2026-11-01", Cents: -50, Canonical: "one"}
	pending := f
	pending.Pending = true
	other := f
	other.Canonical = "two"
	a, b := f, other
	a.Pair = "x"
	b.Pair = "x"
	b.Cents = 50
	cases := []struct {
		name         string
		events       []Event
		total, first int64
		size         int
	}{
		{"replacement", []Event{{1, "p", &pending, nil}, {1, "s", nil, &f}}, 150, 1, 2},
		{"unpair", []Event{{1, "a", &a, &f}, {1, "b", &b, nil}}, 150, 1, 2},
		{"atomic", []Event{{1, "a", nil, &f}, {1, "b", &f, nil}}, 100, 0, 2},
		{"net zero", []Event{{1, "a", nil, &f}, {2, "a", &f, nil}}, 100, 1, 2},
		{"two independent additions", []Event{{1, "a", nil, &f}, {2, "b", nil, &other}}, 200, 1, 1},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			x, e := Evaluate(r, 2, c.events)
			if e != nil || x.Revised != c.total || x.FirstFlip != c.first || len(x.Groups[0].Changes) != c.size || x.Groups[0].Necessary != (c.total == 150) {
				t.Fatal(x, e)
			}
		})
	}
	f.Cents = -maxSafe
	if _, e := Evaluate(r, 1, []Event{{1, "x", nil, &f}}); e != tooLarge {
		t.Fatal("unsafe range accepted")
	}
}
