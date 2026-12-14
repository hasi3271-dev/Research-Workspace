export const MAP_VERSION = 1;
export const NODE_KINDS = { question: '연구 질문', concept: '개념', paper: '논문' };
export const LEARNING_STATUS = { new: '미학습', studying: '공부 중', understood: '설명 가능', review: '복습 필요' };

export function makeConcept(id, title, x, y, kind = 'concept', extra = {}) {
  return { id, type: 'concept', position: { x, y }, data: { title, kind, status: 'new', note: '', question: '', source: '', sourceLocation: '', paperId: '', ...extra } };
}

export function makeDemoMap(id) {
  return {
    version: MAP_VERSION, id, title: '복합양극 속 고체전해질',
    nodes: [
      makeConcept('battery', '리튬이온전지의 작동 원리', 30, 70, 'concept', {status:'understood', note:'학습 기록 예시: 양극·음극·전해질의 역할을 내 말로 설명해 보기.', question:'충전할 때 이온과 전자는 각각 어디로 이동할까?'}),
      makeConcept('transport', '이온 이동과 전자 이동', 30, 250, 'concept', {status:'studying', question:'두 이동 경로를 그림으로 구분할 수 있을까?'}),
      makeConcept('solid', '전고체전지', 350, 70, 'concept', {status:'studying', question:'전해질을 고체로 바꾸면 어떤 질문이 새롭게 생길까?'}),
      makeConcept('cathode', '복합양극', 350, 250, 'concept', {status:'studying', note:'이곳에 내가 이해한 내용을 적습니다.\n\n먼저 확인할 것\n• 각 구성 성분의 역할\n• 이온과 전자의 이동 경로\n• 논문에서 사용한 조성과 조건', question:'복합양극 안에서 고체전해질은 어떤 역할을 할까?'}),
      makeConcept('goal', '어떤 고체전해질을 선택할까?', 350, 450, 'question', {question:'선택 기준을 정하고, 논문에서 근거를 찾아 연결하기.'}),
      makeConcept('conductivity', '이온전도도', 680, 70, 'concept', {question:'논문 간 수치를 비교할 때 어떤 조건을 함께 확인해야 할까?'}),
      makeConcept('interface', '계면 특성', 680, 250, 'concept', {question:'접촉과 계면 반응을 어떻게 나누어 공부할까?'}),
      makeConcept('next', '다음에 읽을 논문', 680, 450, 'paper', {note:'실제 논문을 연결하기 위한 빈 카드입니다. 예시에는 논문이나 실험 수치를 넣지 않았습니다.'}),
    ],
    edges: [
      {id:'e1',source:'battery',target:'solid',label:'선행 개념'},
      {id:'e2',source:'transport',target:'cathode',label:'선행 개념'},
      {id:'e3',source:'solid',target:'cathode',label:'관련 개념'},
      {id:'e4',source:'cathode',target:'goal',label:'연구 질문'},
      {id:'e5',source:'cathode',target:'conductivity',label:'비교 기준'},
      {id:'e6',source:'cathode',target:'interface',label:'비교 기준'},
      {id:'e7',source:'goal',target:'next',label:'근거 찾기'},
    ]
  };
}

export function normalizeMap(value) {
  if (!value || value.version !== MAP_VERSION || !Array.isArray(value.nodes) || !Array.isArray(value.edges)) throw new Error('지원하지 않는 학습 지도 파일입니다.');
  if (value.nodes.length > 500 || value.edges.length > 2000) throw new Error('한 지도에는 개념 500개, 연결 2,000개까지 가져올 수 있습니다.');
  const str = (v, max = 20000) => typeof v === 'string' ? v.slice(0, max) : '';
  const seen = new Set();
  const nodes = value.nodes.map(n => {
    if (!n || typeof n.id !== 'string' || !n.id || seen.has(n.id) || !Number.isFinite(n.position?.x) || !Number.isFinite(n.position?.y) || Math.abs(n.position.x)>100000 || Math.abs(n.position.y)>100000) throw new Error('개념 ID 또는 위치가 올바르지 않습니다.');
    seen.add(n.id);
    const d = n.data || {};
    return makeConcept(n.id, str(d.title, 300) || '이름 없는 개념', n.position.x, n.position.y, Object.hasOwn(NODE_KINDS, d.kind) ? d.kind : 'concept', {
      status: Object.hasOwn(LEARNING_STATUS, d.status) ? d.status : 'new', note: str(d.note), question: str(d.question), source: str(d.source, 2000), sourceLocation: str(d.sourceLocation, 500), paperId: str(d.paperId, 100)
    });
  });
  const edgeIds = new Set();
  const edges = value.edges.map(e => {
    if (!e || typeof e.id !== 'string' || !e.id || edgeIds.has(e.id) || !seen.has(e.source) || !seen.has(e.target) || e.source === e.target) throw new Error('연결 관계가 올바르지 않습니다.');
    edgeIds.add(e.id);
    return {id:e.id, source:e.source, target:e.target, label:str(e.label,100)||'관련 개념'};
  });
  return {version:MAP_VERSION, id:str(value.id,100),title:str(value.title,300)||'새 학습 지도',nodes,edges};
}

export function removeConcept(map, id) {
  return {...map,nodes:map.nodes.filter(n=>n.id!==id),edges:map.edges.filter(e=>e.source!==id&&e.target!==id)};
}

export function safeSourceUrl(value) {
  try {const u=new URL(value); return ['http:','https:'].includes(u.protocol) ? u.href : null;} catch {return null;}
}
