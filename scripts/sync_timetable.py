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
        group=[]; session=None; overrides={}; entries=[]; last={}; holidays=[]
        widths={(m.min_row,m.min_col):m.max_col for m in s.merged_cells.ranges}
        for n,row in enumerate(s.iter_rows(min_row=9,max_col=13,values_only=True),9):
            a=str(row[0] or '')
            g=classes(a)
            if g: group=g; session=None; overrides={}; last={}
            if re.match(r'\d{1,2}h',a):
                last={}; hour=int(a.split('h')[0]); session='Sáng' if hour<12 else 'Chiều' if hour<18 else 'Tối'
            elif a.strip().casefold() in ('sáng','chiều','tối'):
                last={}; session={'sáng':'Sáng','chiều':'Chiều','tối':'Tối'}[a.strip().casefold()]
            for i in range(6):
                v=str(row[1+2*i] or '').strip(); room=str(row[2+2*i] or '').strip()
                c=classes(v)
                if c: overrides[i]=c; last.pop(i,None); continue
                label=' '.join(v.split())
                if group and session and re.match(r'^NGHỈ (?:LỄ|TẾT|BÙ|GIỖ|QUỐC KHÁNH|NGÀY LỄ)(?: |$|:)',label,re.I):
                    col=2+2*i
                    for d in range(i,min(6,widths.get((n,col),col)//2)):
                        holidays.append(dict(day=d,session=session,subject=label,classes=overrides.get(d,overrides.get(i,group))))
                        last.pop(d,None)
                    overrides.pop(i,None)
                    continue
                marker=lambda x: bool(re.fullmatch(r'\s*\(?\s*\*\s*\)?\s*',x))
                if i in last and (marker(v) or marker(room) or (v.upper().startswith('SG:') and re.search(r'\*',v))):
                    last[i]['final']=True
                sg=re.match(r'^SG\s*:\s*(\d+)\s*/\s*(\d+)',v,re.I)
                if sg:
                    if i in last: last[i]['periods']=sg[1]+'/'+sg[2]
                    continue
                if not v or not room or marker(room) or marker(v) or not group or not session or v.startswith(('SG:', 'KHOA ')): continue
                th=bool(re.match(r'TH\s*/',v,re.I))
                entries.append(dict(day=i,session=session,subject=re.sub(r'^TH\s*/\s*','',v,flags=re.I),room=room,th=th,classes=overrides.pop(i,group)))
                last[i]=entries[-1]
        if entries or holidays: weeks[start]=dict(start=start,end=end,title=title,entries=entries,holidays=holidays)
    return sorted(weeks.values(),key=lambda x:x['start'])
def snapshot(weeks, cutoff):
    result={}
    for w in weeks:
        for e in w['entries']:
            if '02' not in e['classes']: continue
            date=(dt.date.fromisoformat(w['start'])+dt.timedelta(days=e['day'])).isoformat()
            if date < cutoff: continue
            key=date+'|'+e['session']
            result.setdefault(key,[]).append(e['subject']+' · '+('Online' if e['room']=='ONL' else e['room'])+(' · TH' if e['th'] else ''))
    return {k:sorted(v) for k,v in result.items()}

def change_history(old,weeks,now):
    history=old.get('changes',[])
    if not old.get('weeks'): return history
    cutoff=dt.datetime.fromisoformat(now).astimezone(dt.timezone(dt.timedelta(hours=7))).date().isoformat()
    a,b=snapshot(old['weeks'],cutoff),snapshot(weeks,cutoff)
    changes=[dict(k=k,before=a.get(k,[]),after=b.get(k,[])) for k in sorted(a.keys()|b.keys()) if a.get(k,[])!=b.get(k,[])]
    return ([dict(at=now,changes=changes)]+history)[:20] if changes else history

if __name__=='__main__':
    import sys
    raw=pathlib.Path(sys.argv[1]).read_bytes() if len(sys.argv)>1 else urllib.request.urlopen(URL,timeout=90).read()
    weeks=parse(openpyxl.load_workbook(io.BytesIO(raw),data_only=True))
    assert weeks, 'No recognized timetable weeks'
    p=pathlib.Path('timetable-data.json')
    old=json.loads(p.read_text()) if p.exists() else {}
    previous={w['start']:w for w in old.get('weeks',[])}
    # Never silently drop a previously published week when the source workbook
    # is temporarily incomplete or the parser fails to recognize that sheet.
    parsed_starts={w['start'] for w in weeks}
    missing=[w for w in old.get('weeks',[]) if w.get('start') not in parsed_starts]
    if missing:
        weeks.extend(missing)
        weeks.sort(key=lambda x:x['start'])
        print('WARNING: preserved previously published weeks missing from this parse:',
              ', '.join(w['start'] for w in missing))
    now=dt.datetime.now(dt.timezone.utc).isoformat()
    for w in weeks:
        prior=previous.get(w['start'])
        if prior and prior['entries']!=w['entries']: w['changed_at']=now
        elif prior and prior.get('changed_at'): w['changed_at']=prior['changed_at']
    p.write_text(json.dumps(dict(updated=now,weeks=weeks,changes=change_history(old,weeks,now)),ensure_ascii=False,separators=(',',':')))
    print('Parsed weeks:',len(weeks))
