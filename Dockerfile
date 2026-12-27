# Optional single-node, private mock backend. Public synthetic replay keeps
# its existing services/sync/Dockerfile and a separate database.
FROM golang:1.26-bookworm AS build
WORKDIR /app
COPY services/sync/go.* ./
RUN go mod download
COPY services/sync .
RUN CGO_ENABLED=0 go build -trimpath -o /sync ./cmd/sync

FROM postgres:16-bookworm
RUN apt-get update && apt-get install -y --no-install-recommends curl tini \
    && rm -rf /var/lib/apt/lists/* && useradd --system --no-create-home mfapp
COPY --from=build /sync /usr/local/bin/mf-sync
COPY database/migrations/*.sql /migrations/
COPY deploy/private/ /opt/private/
ENV PGDATA=/data/pg16 PGHOST=/var/run/postgresql PGDATABASE=myfinance
ENTRYPOINT ["/usr/bin/tini","--","bash","/opt/private/boot.sh"]
CMD []
