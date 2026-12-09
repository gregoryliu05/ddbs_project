"""Check staged files before a local commit without displaying secret values."""
from pathlib import Path
import re
import subprocess

def git(*args):
    return subprocess.check_output(['git', *args])

paths = git('diff', '--cached', '--name-only', '-z').decode().split('\0')
if subprocess.run(['git', 'check-ignore', '-q', '.env']).returncode:
    raise SystemExit('.env must be ignored before committing')
values = []
if Path('.env').exists():
    for line in Path('.env').read_text().splitlines():
        if '=' in line:
            key, value = line.split('=', 1)
            if any(word in key for word in ['PASSWORD', 'TOKEN', 'SECRET']) and value:
                values.append(value.encode())
for path in filter(None, paths):
    if Path(path).name.startswith('.env') or path.startswith(('data/', 'node_modules/', 'docs/superpowers/')):
        raise SystemExit(f'Unexpected staged file: {path}')
    status = subprocess.run(['git','cat-file','-e',':'+path],capture_output=True)
    if status.returncode: continue
    content = git('show', ':'+path)
    if any(v in content for v in values) or re.search(rb'(?:gh[pousr]_[A-Za-z0-9]{20,}|-----BEGIN (?:RSA |OPENSSH )?PRIVATE KEY-----)',content):
        raise SystemExit(f'Potential credential in staged file: {path}')
print('Staged files checked; .env is ignored and local credentials are absent.')
