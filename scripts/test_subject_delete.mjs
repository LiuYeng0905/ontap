import assert from 'node:assert/strict';
import fs from 'node:fs';

const app = fs.readFileSync(new URL('../accounts.js', import.meta.url), 'utf8');
const migration = fs.readFileSync(new URL('../supabase/delete-subject.sql', import.meta.url), 'utf8');

assert.match(app, /const deleteSubject=el\("button","Xóa môn học","lesson-danger"\)/);
assert.match(app, /db\.rpc\("hoho_delete_subject",\{p_id:s\.id\}\)/);
assert.match(app, /db\.storage\.from\("study-lessons"\)\.remove\(paths\)/);
assert.match(app, /Thao tác không thể hoàn tác/);

assert.match(migration, /if not public\.hoho_admin\(\) then\s+raise exception 'FORBIDDEN'/i);
assert.match(migration, /delete from public\.study_history/i);
assert.match(migration, /delete from public\.study_wrong_answers/i);
assert.match(migration, /delete from public\.study_question_reports/i);
assert.match(migration, /delete from public\.study_library/i);
assert.match(migration, /delete from public\.study_subjects/i);
assert.match(migration, /revoke all on function public\.hoho_delete_subject\(uuid\) from public, anon/i);

console.log('Subject deletion feature contract: OK');
