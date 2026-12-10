#!/bin/sh
(
set -eu
case "$MYSQL_USER" in *[!a-zA-Z0-9_]*) exit 1;; esac
MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql -u root <<SQL
CREATE DATABASE IF NOT EXISTS ddbs_test;
GRANT ALL PRIVILEGES ON ddbs_test.* TO '$MYSQL_USER'@'%';
SQL
)
