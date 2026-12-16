import { organizerDraft } from './organizer-input.js';

export const INITIAL_FORM_MAKER_INPUT = Object.freeze({
  planName: '',
  editorEmail: '',
  eventDate: '',
  deadline: '',
  description: '',
});

const editableFields = Object.keys(INITIAL_FORM_MAKER_INPUT);

export const EVENT_TYPE_LABELS = Object.freeze({
  hike: '登山',
  ski: 'スキー・スノーボード',
  outing: 'お出かけ',
});

export function isFormMakerEventType(value) {
  return typeof value === 'string' && Object.hasOwn(EVENT_TYPE_LABELS, value);
}

export function applyProjectTemplate(input, project) {
  const next = {
    ...input,
    eventType: project.eventType,
    eventDate: input.eventDate || String(project.eventDate || ''),
    deadline: input.deadline || String(project.deadline || ''),
  };
  delete next.organizer;
  return next;
}

export function getApplicationDateOrderError({ eventDate = '', deadline = '' } = {}) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(eventDate) || !/^\d{4}-\d{2}-\d{2}$/.test(deadline)) return '';
  return deadline > eventDate ? '応募締切日は実施日以前の日付にしてください。' : '';
}

function editableValues(source) {
  return Object.fromEntries(editableFields
    .filter((key) => source && Object.hasOwn(source, key))
    .map((key) => [key, source[key] ?? '']));
}

export function createInitialFormMakerInput({ project = null, savedInput = null } = {}) {
  const restoringRequest = Boolean(project?.jobId && savedInput);
  const eventType = restoringRequest ? savedInput.eventType : project?.eventType;
  const input = {
    ...INITIAL_FORM_MAKER_INPUT,
    ...editableValues(project?.sampleInput),
    ...editableValues(savedInput),
    ...(savedInput?.organizer ? { organizer: organizerDraft(savedInput.organizer) } : {}),
    ...(project && !(restoringRequest && isFormMakerEventType(eventType))
      ? { planName: String(project.projectName || '') }
      : {}),
  };
  if (isFormMakerEventType(eventType)) {
    if (!restoringRequest) return applyProjectTemplate(input, project);
    input.eventType = eventType;
    delete input.organizer;
  } else if (project) {
    input.eventDate = String(project.eventDate || '');
  }
  return input;
}
