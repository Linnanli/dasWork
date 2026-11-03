import re

def span(s,name):
 lines=s.splitlines(keepends=True)
 pattern=r'^    (?=\S)(?:@.*? )?(?:(?:public|private|static|final|protected)\s+)*(?:[^();{}]+?\s+)?'+re.escape(name)+r'\('
 i=next(i for i,l in enumerate(lines) if re.match(pattern,l));j=i+1
 if not lines[i].rstrip().endswith('}'):
  while j<len(lines) and not re.match(r'^    [^ \n}]',lines[j]):j+=1
 return sum(map(len,lines[:i])),sum(map(len,lines[:j]))
def method(s,name):a,b=span(s,name);return s[a:b]
