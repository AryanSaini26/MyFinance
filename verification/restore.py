"""Disaster recovery rehearsal against only the disposable Actions service."""
import os
import subprocess
import uuid


def drill():
    if (os.getenv("GITHUB_ACTIONS") != "true" or
            os.getenv("TEST_DATABASE_URL") !=
            "postgres://myfinance:ci_only@127.0.0.1:5432/myfinance_test?sslmode=disable"):
        raise RuntimeError("Requires disposable CI database")
    cid, = subprocess.check_output(
        ["docker", "ps", "--filter", "publish=5432", "--format", "{{.ID}}"], text=True
    ).split()
    source = "myfinance_test"
    target = "restore_" + uuid.uuid4().hex

    def pg(tool, *args, data=None):
        return subprocess.check_output(["docker", "exec", "-i", cid, tool,
                                        "-U", "myfinance", *args], input=data, timeout=90)

    def sql(db, statement):
        return pg("psql", "-XAt", "-v", "ON_ERROR_STOP=1", "-d", db, "-c", statement)

    def inventory(db):
        tables = sql(db, "SELECT tablename FROM pg_tables WHERE schemaname='public' "
                         "ORDER BY tablename").decode().splitlines()
        return {name: sql(db, 'SELECT to_jsonb(t)::text FROM public."' +
                           name.replace('"','""') + '" t ORDER BY 1') for name in tables}

    archive = pg("pg_dump", "-Fc", "-d", source)
    pg("createdb", target)
    try:
        pg("pg_restore", "--exit-on-error", "-d", target, data=archive)
        expected, actual = inventory(source), inventory(target)
        if actual != expected or not expected.get("transactions"):
            raise ValueError("Missing or different rows after restore")
        print("RESTORE verified", len(expected), "tables,",
              len(expected["transactions"].splitlines()), "transactions")
    finally:
        pg("dropdb", target)


if __name__ == "__main__":
    drill()
