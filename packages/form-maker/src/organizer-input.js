export const ORGANIZER_FIELDS = Object.freeze({ name: 120, studentId: 80, grade: 10, department: 120, lineName: 120, carModel: 120, carNotes: 1500, notes: 1500 });
export const EMPTY_ORGANIZER = Object.freeze({ name: '', studentId: '', grade: '', department: '', lineName: '', canDrive: false, carModel: '', capacity: '', carNotes: '', notes: '' });

export function organizerDraft(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return Object.fromEntries(Object.keys(EMPTY_ORGANIZER).map(key => [key, key === 'canDrive' ? value[key] === true : key === 'capacity' ? String(value[key] ?? '').slice(0, 10) : String(value[key] ?? '').slice(0, ORGANIZER_FIELDS[key])]));
}

export function canonicalOrganizer(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('企画者の参加情報を確認してください。');
  const answer = {};
  for (const key of Object.keys(EMPTY_ORGANIZER)) {
    if (key === 'canDrive') { if (typeof value[key] !== 'boolean') throw new Error('車出しの回答を選んでください。'); answer[key] = value[key]; continue; }
    if (key === 'capacity') { answer[key] = value.canDrive ? Number(value[key]) : ''; continue; }
    answer[key] = String(value[key] ?? '').trim();
    if (answer[key].length > ORGANIZER_FIELDS[key] || /[\u0000-\u0008\u000B\u000C\u000E-\u001F]/.test(answer[key])) throw new Error('企画者の入力内容が長すぎるか、使えない文字が含まれています。');
  }
  if (['name', 'studentId', 'department', 'lineName'].some(key => !answer[key]) || !['1年', '2年', '3年', '4年', '大学院', 'その他'].includes(answer.grade)) throw new Error('企画者の氏名・学籍番号・学年・学部／学科・LINE表示名を入力してください。');
  if (answer.canDrive && (!answer.carModel || !['number', 'string'].includes(typeof value.capacity) || value.capacity === '' || value.capacity == null || !Number.isInteger(answer.capacity) || answer.capacity < 0 || answer.capacity > 20)) throw new Error('車種と同乗可能人数（0〜20人の整数）を入力してください。');
  if (!answer.canDrive) { answer.carModel = ''; answer.carNotes = ''; }
  return answer;
}
