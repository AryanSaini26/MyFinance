FROM golang:1.26-bookworm
WORKDIR /app
COPY services/sync/go.* ./
RUN go mod download
COPY services/sync ./
COPY database/migrations/*.sql /database/migrations/
# TestDecision compares its synthetic export against the public fixture.
COPY verification/decision/demo.json /verification/decision/demo.json
ENV GOCACHE=/tmp/go-build HOME=/tmp
USER 65532:65532
CMD ["sh", "-ec", "test -n \"$TEST_DATABASE_URL\"; go test -race -count=1 -v ./...; go vet ./...; test -z \"$(gofmt -l .)\""]
