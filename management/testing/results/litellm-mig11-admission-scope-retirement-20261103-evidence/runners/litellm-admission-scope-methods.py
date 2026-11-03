import re

def span(s,name):
    lines=s.splitlines(keepends=True);found=[]
    for i,line in enumerate(lines):
        if not re.match(r'^    \S',line):continue
        head=line.strip()
        while head.startswith('@'):
            match=re.match(r'@[\w.]+(?:\([^)]*\))?\s+',head)
            if not match:break
            head=head[match.end():]
        head=head.split('{',1)[0]
        if '(' not in head or '=' in head:continue
        prefix=head.split('(',1)[0].split()
        if prefix and prefix[-1]==name:found.append(i)
    if not found:raise AssertionError('Declaration not found: '+name)
    i=found[0];j=i+1
    if not lines[i].rstrip().endswith('}'):
        while j<len(lines) and not re.match(r'^    [^ \n}]',lines[j]):j+=1
    return sum(map(len,lines[:i])),sum(map(len,lines[:j]))

def method(s,name):
    a,b=span(s,name);return s[a:b]
