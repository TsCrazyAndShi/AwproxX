# Databases

AWprox X runs on SQLite, PostgreSQL, or MySQL/MariaDB. `DATABASE_URL` decides:

```ini
DATABASE_URL=                                                    # SQLite: data/awprox.db
DATABASE_URL=postgres://awprox:PASSWORD@127.0.0.1:5432/awprox
DATABASE_URL=mysql://awprox:PASSWORD@127.0.0.1:3306/awprox       # MySQL 8.0.13+ or MariaDB 10.2.1+
DATABASE_WAIT_SECONDS=30                                         # how long a start waits for a server that is still coming up
```

Characters such as `@ : / # ?` in a password are written in URL code (`#` is `%23`). TLS to the database: `?sslmode=require` (its certificate and the name in it are checked), or `?sslmode=no-verify` for a server with a certificate of its own. MySQL 8 on another computer needs one of the two, because it takes a password only over an encrypted connection; on the same computer it does not. An address AWprox cannot use stops the start with a reason; it never opens another database instead.

Making the database:

```sql
-- PostgreSQL
CREATE USER awprox PASSWORD '...';
CREATE DATABASE awprox OWNER awprox ENCODING 'UTF8';
```

```sql
-- MySQL, MariaDB
CREATE DATABASE awprox CHARACTER SET utf8mb4;
CREATE USER 'awprox'@'%' IDENTIFIED BY '...';
GRANT ALL ON awprox.* TO 'awprox'@'%';
```

Tables are made at the first start. MySQL should allow packets of at least 16 MB (`max_allowed_packet`, the default is 64 MB in 8.x); AWprox warns when it is less, because synced data and pictures are saved as text.

## Checking

```bash
npm run db:check                                   # the one in .env: reaches it, signs in, tables, a write and a read. It leaves nothing behind
npm run db:check -- mysql://awprox:...@host/awprox  # another one, before using it
```

It says in plain words what is wrong (nobody answers there, wrong password, no such database, no right to make tables, too old, not UTF-8) and never prints the password. The owner sees the same under `db` in the startup console.

```bash
npm run test:databases      # every server test on SQLite, PostgreSQL and MySQL/MariaDB
```

It uses database programs it finds on the computer, on ports and folders of its own, or `TEST_POSTGRES_URL` and `TEST_MYSQL_URL` (an account that may create databases).

## What was wrong

| Problem | Effect | Now |
| --- | --- | --- |
| Every address that was not `postgres://` opened SQLite | `mysql://...` seemed to work, but accounts went into a local file | The address decides, or the start stops |
| `ON CONFLICT`, `TEXT` keys, `key` as a column name | MySQL errors 1064 and 1170: no tables | One `upsert()` and one schema, translated per database (`server/db/`) |
| Two first saves at the same moment on PostgreSQL | "duplicate key", answered as HTTP 500 | Saved once, the other tries again |
| Search for people used `ESCAPE '\'` | Syntax error on MySQL | `ESCAPE '!'`, the same everywhere |
| MySQL 8 sends a key for the password, and its driver refuses that without encryption | A normal account could not sign in, though the address was right | Accepted on the same computer; from another one the error says what to add |
| Two servers starting on an empty database | Half-made tables | One waits for the other |

## Differences that are handled for you

Ids keep upper and lower case apart and sort byte by byte in all three. MySQL ends a transaction at `CREATE TABLE`, so a start that was cut short goes on where it stopped. Deadlocks (`1213`, `40P01`) and serialization errors are tried again.

## Limits

- There is no tool that moves data from one kind of database to another. Decide before people sign up, or move it with a tool such as pgloader.
- Tested on SQLite, PostgreSQL 18.7, MySQL 8.4.10 and MariaDB 10.4.24: every server test, and on MySQL also the steps above with a normal account, a server that goes away and comes back, and a copy put back.
