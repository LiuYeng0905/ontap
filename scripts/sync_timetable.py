import datetime as dt, json, re, pathlib, urllib.request, io
import openpyxl
URL='https://docs.google.com/spreadsheets/d/1PQb_ChHENQu4dmHzsiGkwoq8WciOf3XazkYYiwn915c/export?format=xlsx'
def classes(s):
    m=re.search(r'DS(?:CĐ)?\s*25\.((?:\d{2}\.?)+)A',str(s),re.I)
    return re.findall(r'\d{2}',m[1]) if m else []
def parse(w):
    weeks={}
    for s in w:
        title=str(s.cell(5,1).value)
        dates=re.findall(r'\d{1,2}/\d{1,2}/\d{4}',title)
        if len(dates)!=2: continue
        start,end=[dt.datetime.strptime(x,'%d/%m/%Y').date().isoformat() for x in dates]
        if start < '2026-08-01': continue
        group=[]; session=None; overrides={}; entries=[]
        for row in s.iter_rows(min_row=9,max_col=13,values_only=True):
            a=str(row[0] or '')
            g=classes(a)
            if g: group=g; session=None; overrides={}
            if re.match(r'\d{1,2}h',a):
                hour=int(a.split('h')[0]); session='Sáng' if hour<12 else 'Chiều' if hour<18 else 'Tối'
            for i in range(6):
                v=str(row[1+2*i] or '').strip(); room=str(row[2+2*i] or '').strip()
                c=classes(v)
                if c: overrides[i]=c; continue
                if not v or not room or room in ('(*)','*') or not group or not session or v.startswith(('SG:', 'KHOA ')): continue
                th=bool(re.match(r'TH\s*/',v,re.I))
                entries.append(dict(day=i,session=session,subject=re.sub(r'^TH\s*/\s*','',v,flags=re.I),room=room,th=th,classes=overrides.pop(i,group)))
        if entries: weeks[start]=dict(start=start,end=end,title=title,entries=entries)
    return sorted(weeks.values(),key=lambda x:x['start'])
if __name__=='__main__':
    import sys
    raw=pathlib.Path(sys.argv[1]).read_bytes() if len(sys.argv)>1 else urllib.request.urlopen(URL,timeout=90).read()
    weeks=parse(openpyxl.load_workbook(io.BytesIO(raw),data_only=True))
    assert weeks, 'No recognized timetable weeks'
    p=pathlib.Path('timetable-data.json')
    old=json.loads(p.read_text()) if p.exists() else {}
    previous={w['start']:w for w in old.get('weeks',[])}
    now=dt.datetime.now(dt.timezone.utc).isoformat()
    for w in weeks:
        prior=previous.get(w['start'])
        if prior and prior['entries']!=w['entries']: w['changed_at']=now
        elif prior and prior.get('changed_at'): w['changed_at']=prior['changed_at']
    p.write_text(json.dumps(dict(updated=now,weeks=weeks),ensure_ascii=False,separators=(',',':')))
    print('Parsed weeks:',len(weeks))
