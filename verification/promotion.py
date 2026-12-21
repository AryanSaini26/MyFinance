"""Disposable local PostgreSQL replication drill. No application connections."""

import json
import os
import socket
import subprocess
import tempfile
import time
from pathlib import Path

ENV = {k: v for k, v in os.environ.items() if not k.startswith("PG")}


def run(*cmd):
    return subprocess.check_output(cmd, env=ENV, text=True, timeout=45).strip()


def free_port():
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


def drill(root, synchronous):
    primary, replica = root / "primary", root / "replica"
    src = free_port()
    active = set()

    def sql(port, query):
        return run(
            "psql",
            "-XAtq",
            "-v",
            "ON_ERROR_STOP=1",
            "-h",
            "127.0.0.1",
            "-p",
            str(port),
            "-d",
            "postgres",
            "-c",
            query,
        )

    def start(path, port):
        run(
            "pg_ctl",
            "-D",
            path,
            "-l",
            root / (path.name + ".log"),
            "-o",
            f"-p {port} -h 127.0.0.1 -c unix_socket_directories='' -c statement_timeout=15000",
            "-w",
            "start",
        )
        active.add(path)

    def stop(path, mode="fast"):
        run("pg_ctl", "-D", path, "-m", mode, "-w", "stop")
        active.remove(path)

    try:
        run("initdb", "-D", primary, "-E", "UTF8", "--locale=C", "-A", "trust")
        start(primary, src)
        sql(src, "CREATE TABLE effects(id integer PRIMARY KEY, cents integer NOT NULL)")
        sql(src, "INSERT INTO effects SELECT i,125 FROM generate_series(1,100) AS i")
        run(
            "pg_basebackup",
            "-h",
            "127.0.0.1",
            "-p",
            str(src),
            "-D",
            replica,
            "-R",
            "-X",
            "stream",
        )
        dst = free_port()
        start(replica, dst)
        for _ in range(100):
            if (
                sql(
                    src,
                    "SELECT count(*) FROM pg_stat_replication WHERE state='streaming'",
                )
                == "1"
            ):
                break
            time.sleep(0.1)
        else:
            raise RuntimeError("standby failed to stream")
        if synchronous:
            sql(src, "ALTER SYSTEM SET synchronous_standby_names='*'")
            sql(src, "SELECT pg_reload_conf()")
        for _ in range(100):
            if sql(src, "SELECT sync_state FROM pg_stat_replication") == (
                "sync" if synchronous else "async"
            ):
                break
            time.sleep(0.1)
        else:
            raise RuntimeError("unexpected sync state")
        # Identical disruption. The standby disappears before the 101st write.
        stop(replica)
        mode = "remote_apply" if synchronous else "local"
        process = subprocess.Popen(
            [
                "psql",
                "-XAtq",
                "-v",
                "ON_ERROR_STOP=1",
                "-h",
                "127.0.0.1",
                "-p",
                str(src),
                "-d",
                "postgres",
                "-c",
                f"SET synchronous_commit={mode}; INSERT INTO effects VALUES(101,125)",
            ],
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            env=ENV,
        )
        try:
            if synchronous:
                for _ in range(100):
                    if (
                        sql(
                            src,
                            "SELECT count(*) FROM pg_stat_activity WHERE wait_event='SyncRep'",
                        )
                        == "1"
                    ):
                        break
                    time.sleep(0.05)
                else:
                    raise RuntimeError("did not observe the blocked commit")
                assert process.poll() is None
            else:
                assert process.wait(timeout=10) == 0
            began = time.monotonic()
            stop(primary, "immediate")
            process.communicate(timeout=10)
            assert (process.returncode != 0) == synchronous
        finally:
            if process.poll() is None:
                process.kill()
                process.wait()
        start(replica, dst)
        run("pg_ctl", "-D", replica, "-w", "promote")
        sql(dst, "INSERT INTO effects VALUES (102,125)")
        elapsed = round(time.monotonic() - began, 3)
        assert (
            sql(
                dst,
                "SELECT count(*) FROM effects WHERE id BETWEEN 1 AND 100 AND cents=125",
            )
            == "100"
        )
        assert sql(dst, "SELECT count(*) FROM effects WHERE id=101") == "0"
        assert sql(dst, "SELECT count(*) FROM effects") == "101"
        return dict(
            commit=mode,
            acknowledged=100 if synchronous else 101,
            missing_acknowledged=0 if synchronous else 1,
            blocked=int(synchronous),
            seconds_to_new_write=elapsed,
        )
    finally:
        for path in list(active):
            stop(path, "immediate")


if __name__ == "__main__":
    print(run("pg_ctl", "--version"))
    for trial in range(3):
        for sync in (trial % 2 == 1, trial % 2 == 0):
            with tempfile.TemporaryDirectory() as tmp:
                print(
                    json.dumps(dict(trial=trial, **drill(Path(tmp), sync))), flush=True
                )
