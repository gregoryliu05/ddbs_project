"""Run the supplied JSON-line generator reproducibly; its Python is a course input."""
import argparse
import ast
import hashlib
import json
import os
from pathlib import Path
import random
import subprocess
import time

parser = argparse.ArgumentParser()
parser.add_argument('--archive', required=True)
parser.add_argument('--output', default='data/course')
parser.add_argument('--size', choices=['10G','50G','100G'], default='10G')
parser.add_argument('--seed', type=int, default=42)
parser.add_argument('--users', type=int, default=10000)
parser.add_argument('--articles', type=int, default=10000)
parser.add_argument('--reads', type=int, default=1000000)
args = parser.parse_args()
if min(args.users,args.articles,args.reads) < 1:
    parser.error('Record counts must be positive')
archive = Path(args.archive).resolve()
output = Path(args.output).resolve()
output.mkdir(parents=True,exist_ok=True)
if any((output / f).exists() for f in ['user.dat','article.dat','read.dat']):
    raise SystemExit('Output already contains generated records; choose a new output directory')
names = subprocess.check_output(['bsdtar','-tf',str(archive)],text=True).splitlines()
if any(Path(n).is_absolute() or '..' in Path(n).parts for n in names):
    raise SystemExit('Unsafe archive member')
print('Extracting generator and source media...',flush=True)
subprocess.run(['bsdtar','-xf',str(archive),'-C',str(output)],check=True)
source = output / ('genTable_mongoDB'+args.size+'.py')
tree = ast.parse(source.read_text())
# These imports are unused by the supplied programs. Verify before removing them.
used = {n.id for n in ast.walk(tree) if isinstance(n,ast.Name) and isinstance(n.ctx,ast.Load)}
class Configure(ast.NodeTransformer):
    def visit_Import(self,node):
        if all(a.name=='numpy' and (a.asname or 'numpy') not in used for a in node.names): return None
        return node
    def visit_ImportFrom(self,node):
        if node.module=='PIL' and all((a.asname or a.name) not in used for a in node.names): return None
        return node
    def visit_Assign(self,node):
        overrides={'USERS_NUM':args.users,'ARTICLES_NUM':args.articles,'READS_NUM':args.reads}
        if len(node.targets)==1 and isinstance(node.targets[0],ast.Name) and node.targets[0].id in overrides:
            node.value=ast.Constant(overrides[node.targets[0].id])
        return node
tree=ast.fix_missing_locations(Configure().visit(tree))
random.seed(args.seed)
original_listdir=os.listdir
os.listdir=lambda path='.':sorted(original_listdir(path))
started=time.time()
os.chdir(output)
print(f'Generating {args.users} users, {args.articles} articles, {args.reads} reads...',flush=True)
try:
    exec(compile(tree,str(source),'exec'),{'__name__':'__main__'})
finally:
    os.listdir=original_listdir
def digest(path):
    h=hashlib.sha256()
    with path.open('rb') as f:
        for chunk in iter(lambda:f.read(1024*1024),b''):h.update(chunk)
    return h.hexdigest()
files=list((output/'articles').rglob('*'))
media=[p for p in files if p.is_file()]
manifest={'generator':source.name,'generatorSha256':digest(source),'seed':args.seed,'users':args.users,'articles':args.articles,'reads':args.reads,'mediaFiles':len(media),'mediaBytes':sum(p.stat().st_size for p in media),'elapsedSeconds':time.time()-started,'recordSha256':{f:digest(output/f) for f in ['user.dat','article.dat','read.dat']},'adaptations':['removed verified-unused numpy/PIL imports','configured record counts','seeded random','sorted input directory listings']}
(output/'generation.json').write_text(json.dumps(manifest,indent=2)+'\n')
print(json.dumps(manifest,indent=2),flush=True)
