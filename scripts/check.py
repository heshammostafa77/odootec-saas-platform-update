#!/usr/bin/env python3
import glob
from pathlib import Path
import os,shutil,subprocess,sys
root=Path(__file__).resolve().parents[1];upstream=root/'vendor/hmlab'
env=dict(os.environ)
if os.name=='nt':
    bash_dir=Path(os.environ.get('ProgramFiles','C:/Program Files'))/'Git/bin'
    if not (bash_dir/'bash.exe').exists():raise SystemExit('Install Git for Windows (Git Bash) to run upstream shell tests; WSL is not required.')
    env['PATH']=str(bash_dir)+os.pathsep+env.get('PATH','')
def run(args,cwd=root):subprocess.run(args,cwd=cwd,check=True,env=env)
run([sys.executable,'scripts/guard.py'])
run([sys.executable,'-m','unittest','discover','-s','tests','-v'])
run(['node','--test',*sorted(str(p) for p in (upstream/'tests').glob('*.test.mjs'))],upstream)
run([sys.executable,'-m','unittest','discover','-s','tests','-p','test_*.py'],upstream)
if shutil.which('helm'):run(['helm','lint','chart','--set','auth.existingSecret=validation-only'],upstream)
else:raise SystemExit('Helm missing: install it and repeat checks before publishing')
print('All foundation/upstream checks passed. Provider apply and HA acceptance remain pending.')
