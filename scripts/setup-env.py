"""Create a local configuration with random credentials; never print them."""
from pathlib import Path
import secrets
path = Path('.env')
if path.exists():
    raise SystemExit('.env already exists; leaving it unchanged')
path.write_text('DB_USER=ddbs\nDB_NAME=ddbs\nDB_PASSWORD=' + secrets.token_hex(24) + '\nDB_ROOT_PASSWORD=' + secrets.token_hex(24) + '\nPORT=3000\n')
path.chmod(0o600)
print('Created private .env. Integration checks use the separate ddbs_test database.')
