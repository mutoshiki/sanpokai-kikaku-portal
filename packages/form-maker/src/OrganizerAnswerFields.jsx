import { useState } from 'react';
import { Accordion, AccordionItem, Button, Checkbox, Select, SelectItem, TextArea, TextInput } from '@carbon/react';
import { EMPTY_ORGANIZER, ORGANIZER_FIELDS } from './organizer-input.js';

export default function OrganizerAnswerFields({ value, onChange }) {
  const [editing, setEditing] = useState(false);
  const update = key => event => onChange({ ...value, [key]: event.target.value });
  const field = ([key, label]) => <TextInput key={key} id={`organizer-${key}`} labelText={`${label}（必須）`} required maxLength={ORGANIZER_FIELDS[key]} value={value[key]} onChange={update(key)} />;
  return <section className="form-maker-organizer">
    <Checkbox className="form-maker-organizer__toggle" id="include-organizer" labelText="企画者として自分も参加する" checked={Boolean(value)} onChange={(_, { checked }) => onChange(checked ? { ...EMPTY_ORGANIZER } : null)} />
    {value && !editing && <div className="form-maker-organizer__summary"><p>{value.name || '氏名未入力'} · 企画者 · {value.canDrive ? '車あり' : '車なし'}</p><Button kind="ghost" size="sm" onClick={() => setEditing(true)}>編集</Button></div>}
    {value && editing && <fieldset className="form-maker-organizer__fields">
      <legend>自分の参加情報</legend>
      <p>企画者は抽選対象外で、参加者に含まれます。</p>
      {[['name', '氏名'], ['studentId', '学籍番号']].map(field)}
      <Select id="organizer-grade" labelText="学年（必須）" required value={value.grade} onChange={update('grade')}><SelectItem value="" text="選択してください" />{['1年', '2年', '3年', '4年', '大学院', 'その他'].map(grade => <SelectItem key={grade} value={grade} text={grade} />)}</Select>
      {[['department', '学部・学科'], ['lineName', 'LINEの表示名']].map(field)}
      <Checkbox className="form-maker-organizer__toggle" id="organizer-drive" labelText="車を出せる" checked={value.canDrive} onChange={(_, { checked }) => onChange({ ...value, canDrive: checked })} />
      {value.canDrive && <>
        <TextInput id="organizer-carModel" labelText="車種（必須）" required maxLength={120} value={value.carModel} onChange={update('carModel')} />
        <TextInput id="organizer-capacity" labelText="同乗可能人数（必須）" helperText="運転手を除く人数" type="number" min="0" max="20" step="1" required value={value.capacity} onChange={update('capacity')} />
      </>}
      <Accordion><AccordionItem title="補足を入力（任意）"><div className="form-maker-organizer__notes">
        {value.canDrive && <TextArea id="organizer-carNotes" labelText="車についての備考（任意）" rows={2} maxLength={1500} value={value.carNotes} onChange={update('carNotes')} />}
        <TextArea id="organizer-notes" labelText="連絡事項（任意）" rows={2} maxLength={1500} value={value.notes} onChange={update('notes')} />
      </div></AccordionItem></Accordion>
      <Button kind="ghost" size="sm" onClick={() => setEditing(false)}>入力を閉じる</Button>
    </fieldset>}
  </section>;
}
