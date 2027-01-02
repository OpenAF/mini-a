#!/bin/bash
set -eu
cd "${R:?set R to an empty private work directory}"
fetch() {
  test -s "$1" || (curl --max-time 300 --retry 2 -fsSL "$2" -o "$1.part" && mv "$1.part" "$1")
}
raw=https://raw.githubusercontent.com
aw=$raw/lorint/AdventureWorks-for-Postgres/b474991f0df1c4bf55ca4735eb0254ca0709eed2
pg=$raw/devrimgunduz/pagila/3ae5bbbe680cc969f297b17645abffbed8775222
fetch install.sql "$aw/install.sql"
fetch update_csvs.rb "$aw/update_csvs.rb"
fetch aw.zip https://github.com/Microsoft/sql-server-samples/releases/download/adventureworks/AdventureWorks-oltp-install-script.zip
fetch v2-pagila-schema.sql "$pg/pagila-schema.sql"
fetch v2-pagila-data.sql "$pg/pagila-data.sql"
fetch chinook.sql "$raw/lerocha/chinook-database/7f67772503d71ba90f19283c38e93923addb43fa/ChinookDatabase/DataSources/Chinook_PostgreSql.sql"
