"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ReactFlow, Background, Controls, MiniMap, Handle, Position, NodeChangeset, MarkerType } from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import './learning-map.css';
import { LEARNING_STATUS, NODE_KINDS, makeConcept, makeDemoMap, normalizeMap, removeConcept, safeSourceUrl } from '../lib/learning-map';

const STORAGE_KEY = 'research-workspace:learning-map-demo:v1';
const uid = () => crypto.randomUUID();
const steps = [
  {title:'개념을 눌러 보세요',body:'지도에서 “복합양극”을 선택하면 오른쪽에 개념 노트가 열립니다.',node:'cathode'},
  {title:'내 말로 정리하세요',body:'“내 말로 설명”에 내용을 적고 학습 상태를 바꿔 보세요. 변경 내용은 자동 저장됩니다.',node:'cathode'},
  {title:'모르는 개념을 연결하세요',body:'카드의 + 버튼으로 새 가지를 만드세요. 카드 옆 연결점을 다른 카드로 끌면 자유롭게 연결할 수 있습니다.',node:'interface'},
  {title:'근거를 함께 남기세요',body:'출처에 논문 링크와 페이지를 기록하세요. 예시의 논문 카드는 실제 논문을 연결하기 위한 빈 카드입니다.',node:'next'},
];

// 화면 표시용 색상(연결선·미니맵). 카드·패널 색은 learning-map.css의 변수에서 관리합니다.
const EDGE_COLOR = {base:'#b9b4aa', related:'#5b6b7d', active:'#2d5f8b'};
const MINIMAP_COLOR = {concept:'#9fb4cb', question:'#b7a6cf', paper:'#d6bd8f'};

// 카드 한 장. 위계: ① 종류 배지 + 학습 상태  ② 제목(최대 3줄, 전체는 title 툴팁)  ③ 노트/질문 표시 + 가지 추가.
// data.related / data.dimmed 는 화면 표시용으로만 계산되며 저장 데이터에는 들어가지 않습니다.
function ConceptNode({data, selected}) {
  const flags=[data.note?.trim()&&'노트',data.question?.trim()&&'질문'].filter(Boolean);
  return <div className={`lm-node lm-kind-${data.kind} ${selected?'is-selected':''} ${data.related?'is-related':''} ${data.dimmed?'is-dimmed':''}`}>
    <Handle type="target" position={Position.Left}/>
    <div className="lm-node-top"><span className="lm-node-kind">{NODE_KINDS[data.kind]}</span><span className={`lm-status-pill ${data.status}`}><i aria-hidden="true"/>{LEARNING_STATUS[data.status]}</span></div>
    <strong title={data.title}>{data.title}</strong>
    <div className="lm-node-bottom"><span className="lm-node-flags">{flags.map(f=><em key={f}>{f}</em>)}</span><button className="nodrag nopan" aria-label={`${data.title}에 가지 추가`} title="연결된 개념 추가" onClick={e=>{e.stopPropagation();data.onAdd();}}>+</button></div>
    <Handle type="source" position={Position.Right}/>
  </div>;
}
const nodeTypes = {concept:ConceptNode};

export default function LearningMap({demo=false,userId=null,papers=[],loadMaps=null,saveMap=null}) {
  const localMode = demo || !userId;
  const [maps,setMaps]=useState([]);
  const [activeId,setActiveId]=useState(null);
  const [selectedId,setSelectedId]=useState('cathode');
  const [edgeId,setEdgeId]=useState(null);
  const [ready,setReady]=useState(false);
  const [saveStatus,setSaveStatus]=useState('불러오는 중');
  const [error,setError]=useState('');
  const [query,setQuery]=useState('');
  const [onlyQuestions,setOnlyQuestions]=useState(false);
  const [tour,setTour]=useState(0);
  const [notice,setNotice]=useState('');
  const [revision,setRevision]=useState(0);
  const [retry,setRetry]=useState(0);
  const [instance,setInstance]=useState(null);
  // 화면 전용 상태(저장되지 않음): 노트 패널 넓게 보기, 작은 화면에서 보이는 패널(지도/노트)
  const [wideNote,setWideNote]=useState(false);
  const [pane,setPane]=useState('map');
  const fileInput=useRef(null);
  const mapsRef=useRef(maps);
  const history=useRef([]);
  const dirty=useRef(new Set());
  const queue=useRef(Promise.resolve());
  const session=useRef(0);
  const writeVersion=useRef(0);
  const map=maps.find(m=>m.id===activeId);
  const selected=map?.nodes.find(n=>n.id===selectedId);
  const edge=map?.edges.find(e=>e.id===edgeId);
  mapsRef.current=maps;

  useEffect(()=>{
    let live=true; const generation=++session.current;
    setReady(false);setError('');history.current=[];dirty.current.clear();
    async function load() {
      try {
        let loaded=[];
        if(localMode) {
          const raw=localStorage.getItem(STORAGE_KEY);
          if(raw) {const parsed=JSON.parse(raw); if(!Array.isArray(parsed)||parsed.length>50) throw new Error(); loaded=parsed.map(normalizeMap);}
        } else loaded=(await loadMaps()).map(normalizeMap);
        if(!live||generation!==session.current)return;
        if(!loaded.length)loaded=[makeDemoMap(uid())];
        setMaps(loaded);setActiveId(loaded[0].id);setSelectedId(loaded[0].nodes.some(n=>n.id==='cathode')?'cathode':loaded[0].nodes[0]?.id||null);
        setSaveStatus(localMode?'이 브라우저에 저장':'수정하면 계정에 저장');setReady(true);
      } catch {
        if(live){setError('지도를 불러오지 못했습니다. 기존 데이터는 덮어쓰지 않았습니다. 다시 불러오거나 백업을 확인해 주세요.');setSaveStatus('불러오기 실패');}
      }
    }
    load(); return()=>{live=false;session.current++;};
  },[localMode,userId,loadMaps,retry]);

  // Local demo writes synchronously after every edit, including before a tab closes.
  // Cloud writes are serialized and debounced; errors keep dirty maps for retry.
  useEffect(()=>{
    if(!ready||!dirty.current.size)return;
    if(localMode) {
      try {localStorage.setItem(STORAGE_KEY,JSON.stringify(maps));dirty.current.clear();setSaveStatus('이 브라우저에 저장됨');setError('');}
      catch {setSaveStatus('저장 실패');setError('브라우저 저장 공간에 저장하지 못했습니다. JSON 백업을 내려받아 주세요.');}
      return;
    }
    setSaveStatus('저장 대기 중');
    const generation=session.current;
    const timer=setTimeout(()=>{
      const pending=[...dirty.current].map(id=>mapsRef.current.find(m=>m.id===id)).filter(Boolean);
      const version=writeVersion.current;
      const persist=saveMap;
      queue.current=queue.current.catch(()=>{}).then(async()=>{
        if(generation!==session.current)return;
        setSaveStatus('계정에 저장 중');
        try {
          for(const snapshot of pending)await persist(normalizeMap(snapshot));
          if(generation!==session.current)return;
          if(version===writeVersion.current){pending.forEach(m=>dirty.current.delete(m.id));setSaveStatus('계정에 저장됨');setError('');}
        } catch {if(generation===session.current){setSaveStatus('저장 실패');setError('계정 저장에 실패했습니다. 네트워크와 로그인을 확인하고 다시 저장하세요. JSON 백업도 가능합니다.');}}
      });
    },700);
    return()=>clearTimeout(timer);
  },[maps,ready,localMode,saveMap,revision]);

  useEffect(()=>{
    const warn=e=>{if(dirty.current.size){e.preventDefault();e.returnValue='';}};
    window.addEventListener('beforeunload',warn);return()=>window.removeEventListener('beforeunload',warn);
  },[]);

  const editMap=useCallback((id,change,remember=true)=>{
    const current=mapsRef.current; const before=current.find(m=>m.id===id);if(!before)return;
    if(remember){history.current.push(structuredClone(before));if(history.current.length>50)history.current.shift();}
    dirty.current.add(id);writeVersion.current++;
    const next=current.map(m=>m.id===id?change(m):m);mapsRef.current=next;setMaps(next);
  },[]);
  const updateConcept=(patch,remember=true)=>editMap(activeId,m=>({...m,nodes:m.nodes.map(n=>n.id===selectedId?{...n,data:{...n.data,...patch}}:n)}),remember);
  const rememberField=()=>{if(map){history.current.push(structuredClone(map));if(history.current.length>50)history.current.shift();}};
  const undo=()=>{const prior=history.current.pop();if(!prior)return;editMap(prior.id,()=>prior,false);setActiveId(prior.id);setNotice('마지막 변경을 되돌렸습니다.');};
  const addConcept=useCallback((parentId=null,position=null)=>{
    const current=mapsRef.current.find(m=>m.id===activeId);if(!current||current.nodes.length>=500)return;
    const parent=current.nodes.find(n=>n.id===parentId);
    const siblingCount=current.edges.filter(e=>e.source===parentId).length;
    const id=uid();
    const node=makeConcept(id,'새 개념',position?.x??(parent?parent.position.x+310:160),position?.y??(parent?parent.position.y+siblingCount*150:160));
    editMap(activeId,m=>({...m,nodes:[...m.nodes,node],edges:parent?[...m.edges,{id:uid(),source:parentId,target:id,label:'관련 개념'}]:m.edges}));
    setSelectedId(id);setEdgeId(null);setOnlyQuestions(false);setQuery('');setNotice('새 개념을 추가했습니다. 오른쪽에서 이름을 바꿔 보세요.');
  },[activeId,editMap]);
  const focusConcept=(id)=>{setSelectedId(id);setEdgeId(null);const n=map?.nodes.find(n=>n.id===id);if(n&&instance)instance.setCenter(n.position.x+120,n.position.y+60,{zoom:0.95,duration:350});};
  const newMap=()=>{
    if(maps.length>=50){setError('지도는 최대 50개까지 만들 수 있습니다.');return;}
    const id=uid();const fresh={version:1,id,title:'새 연구 주제',nodes:[makeConcept(uid(),'내가 알고 싶은 질문',300,180,'question')],edges:[]};
    dirty.current.add(id);writeVersion.current++;setMaps([...maps,fresh]);setActiveId(id);setSelectedId(fresh.nodes[0].id);setTour(-1);history.current=[];
  };
  const exportMap=()=>{
    const blob=new Blob([JSON.stringify(normalizeMap(map),null,2)],{type:'application/json'});
    const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=`learning-map-${map.id}.json`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  };
  const importMap=async e=>{
    const file=e.target.files?.[0];e.target.value='';if(!file)return;
    try {
      if(file.size>5*1024*1024)throw new Error('5MB 이하의 JSON 파일을 선택하세요.');
      if(maps.length>=50)throw new Error('지도는 최대 50개까지 가져올 수 있습니다.');
      const imported=normalizeMap(JSON.parse(await file.text()));imported.id=uid();
      dirty.current.add(imported.id);writeVersion.current++;
      setMaps(prev=>[...prev,imported]);setActiveId(imported.id);setSelectedId(imported.nodes[0]?.id);setError('');setNotice('기존 지도를 유지하고 새 지도로 가져왔습니다.');
    } catch(err){setError(err instanceof SyntaxError?'JSON 형식이 올바르지 않습니다.':err.message);}
  };
  // 선택한 카드(또는 연결선)와 직접 이어진 카드 id 집합 — 강조 표시에만 사용합니다.
  const relatedIds=useMemo(()=>{
    const ids=new Set();if(!map)return ids;
    if(selectedId)map.edges.forEach(e=>{if(e.source===selectedId)ids.add(e.target);if(e.target===selectedId)ids.add(e.source);});
    else if(edgeId){const e=map.edges.find(x=>x.id===edgeId);if(e){ids.add(e.source);ids.add(e.target);}}
    return ids;
  },[map,selectedId,edgeId]);
  const focusing=Boolean(selectedId||edgeId);
  const nodes=useMemo(()=>map?.nodes.map(n=>({...n,selected:n.id===selectedId,hidden:onlyQuestions&&n.data.kind!=='question'&&!n.data.question,data:{...n.data,related:relatedIds.has(n.id),dimmed:Boolean(query&&!n.data.title.toLowerCase().includes(query.toLowerCase()))||(focusing&&n.id!==selectedId&&!relatedIds.has(n.id)),onAdd:()=>addConcept(n.id)}}))||[],[map,selectedId,query,onlyQuestions,addConcept,relatedIds,focusing]);
  const visibleIds=new Set(nodes.filter(n=>!n.hidden).map(n=>n.id));
  // 연결선 3단계: 기본(옅은 회색) / 선택 카드에 닿은 선(진한 회색) / 선택한 선(포인트 색). 화살표로 방향 표시.
  const edges=map?.edges.map(e=>{
    const active=e.id===edgeId, related=!active&&Boolean(selectedId)&&(e.source===selectedId||e.target===selectedId);
    const color=active?EDGE_COLOR.active:related?EDGE_COLOR.related:EDGE_COLOR.base;
    return {...e,hidden:!visibleIds.has(e.source)||!visibleIds.has(e.target),selected:active,type:'smoothstep',className:active?'is-active':related?'is-related':'',zIndex:active||related?1:0,
      markerEnd:{type:MarkerType.ArrowClosed,width:14,height:14,color},
      style:{stroke:color,strokeWidth:active?2.6:related?2:1.4},
      labelStyle:{fill:active?'#1f4469':related?'#2b3138':'#4c535c',fontSize:12.5,fontWeight:active||related?650:500},
      labelShowBg:true,labelBgPadding:[8,4],labelBgBorderRadius:6,
      labelBgStyle:{fill:active?'#eef3f8':'#fffefb',stroke:active?'#9fb8d1':related?'#b8b2a7':'#e2ddd3',strokeWidth:1}};
  })||[];
  const connected=map?.edges.filter(e=>e.source===selectedId||e.target===selectedId)||[];
  const linkedPaper=papers.find(p=>p.id===selected?.data.paperId);
  const sourceUrl=safeSourceUrl(selected?.data.source);
  const mastered=map?.nodes.filter(n=>n.data.status==='understood').length||0;

  if(!ready)return <div className="lm-loading"><h2>학습 지도</h2><p>{error||'지도를 준비하고 있습니다.'}</p>{error&&<button onClick={()=>setRetry(n=>n+1)}>다시 불러오기</button>}</div>;

  // 저장 상태 문구를 상태 점 색상으로도 구분합니다(문구는 기존 그대로).
  const saveTone=saveStatus.includes('실패')?'is-error':saveStatus.includes('중')||saveStatus.includes('대기')?'is-busy':'is-ok';
  const selectConcept=id=>{setSelectedId(id);setEdgeId(null);};

  return <section className="lm-app" aria-label="학습 지도">
    {/* ① 머리글: 한 줄로 압축해 캔버스에 세로 공간을 더 줍니다. */}
    <header className="lm-heading">
      <div className="lm-heading-text"><div className="lm-kicker">학습 지도</div><h1>질문에서 시작하는 학습 지도</h1><p>개념을 연결하고, 내 말로 정리하고, 근거를 남기세요.</p></div>
      <span className="lm-mode">{localMode?'체험 모드 · 브라우저 저장':'내 계정 · 비공개 지도'}</span>
    </header>
    {localMode&&<p className="lm-demo-note">직접 편집할 수 있는 예시입니다. 이 브라우저에만 저장되며 실제 연구 자료와 분리됩니다. 다른 브라우저에서 쓰려면 JSON 백업을 이용하세요.</p>}
    {error&&<div className="lm-error" role="alert"><span>{error}</span><button onClick={()=>setRevision(n=>n+1)}>다시 저장</button></div>}

    {/* ② 작은 화면 전용: 지도/노트 전환. 큰 화면에서는 CSS로 숨기고 세 영역을 모두 보여 줍니다. */}
    <div className="lm-pane-switch" role="tablist" aria-label="보기 전환">
      <button role="tab" aria-selected={pane==='map'} className={pane==='map'?'active':''} onClick={()=>setPane('map')}>지도</button>
      <button role="tab" aria-selected={pane==='note'} className={pane==='note'?'active':''} onClick={()=>setPane('note')}><span>노트</span>{selected&&<small>{selected.data.title}</small>}{!selected&&edge&&<small>연결 편집</small>}</button>
    </div>

    <div className={`lm-layout show-${pane} ${wideNote?'wide-note':''}`}>
      {/* ③ 좌측: 지도 목록 · 진행도 · 범례 · 백업 */}
      <aside className="lm-topics" aria-label="학습 지도 목록">
        <div className="lm-section-heading"><b>내 학습 지도</b><button onClick={newMap} aria-label="새 학습 지도" title="새 학습 지도">+</button></div>
        <div className="lm-topic-list">
          {maps.map(m=><button key={m.id} className={`lm-topic ${m.id===activeId?'active':''}`} aria-current={m.id===activeId?'true':undefined} onClick={()=>{setActiveId(m.id);setSelectedId(m.nodes[0]?.id);setEdgeId(null);setQuery('');setOnlyQuestions(false);history.current=[];}}><b>{m.title}</b><small>개념 {m.nodes.length} · 연결 {m.edges.length}</small></button>)}
        </div>
        <div className="lm-progress"><span>내 말로 설명 가능한 개념</span><b>{mastered}<small> / {map.nodes.length}</small></b><div aria-hidden="true"><i style={{width:`${map.nodes.length?mastered/map.nodes.length*100:0}%`}}/></div></div>
        <div className="lm-legend">
          <b>카드 종류</b><span><i className="kind concept"/>개념</span><span><i className="kind question"/>연구 질문</span><span><i className="kind paper"/>논문</span>
          <b>학습 상태</b>{Object.entries(LEARNING_STATUS).map(([v,t])=><span key={v}><i className={`status ${v}`}/>{t}</span>)}
        </div>
        <div className="lm-topic-footer"><button onClick={exportMap}>JSON 백업</button><button onClick={()=>fileInput.current.click()}>백업 가져오기</button><input ref={fileInput} type="file" accept=".json,application/json" hidden onChange={importMap}/><small>예시 내용은 학습 구조를 보여주기 위한 질문과 메모입니다.</small></div>
      </aside>

      {/* ④ 가운데: 지도 제목 · 도구 모음 · 캔버스 */}
      <div className="lm-workspace">
        <div className="lm-map-bar"><input className="lm-map-title" aria-label="지도 제목" value={map.title} maxLength={300} onFocus={rememberField} onChange={e=>editMap(activeId,m=>({...m,title:e.target.value}),false)}/><span aria-live="polite" className={`lm-save ${saveTone}`}><i aria-hidden="true"/>{saveStatus}</span></div>
        {/* 도구 순서: 만들기·되돌리기 → 찾기·거르기 → 보기·도움말 */}
        <div className="lm-toolbar" role="toolbar" aria-label="지도 도구">
          <div className="lm-tool-group"><button className="lm-primary" onClick={()=>addConcept()}>+ 개념 추가</button><button onClick={undo} disabled={!history.current.length} title="마지막 변경 되돌리기">↶ 실행 취소</button></div>
          <span className="lm-tool-sep" aria-hidden="true"/>
          <div className="lm-tool-group lm-tool-find">
            <label className="lm-search"><span aria-hidden="true">⌕</span><input aria-label="개념 검색" placeholder="개념 검색" value={query} onChange={e=>setQuery(e.target.value)}/>{query&&<button className="lm-search-clear" aria-label="검색어 지우기" onClick={()=>setQuery('')}>×</button>}</label>
            <button className={`lm-filter ${onlyQuestions?'active':''}`} aria-pressed={onlyQuestions} onClick={()=>setOnlyQuestions(v=>!v)}>질문 있는 개념만</button>
          </div>
          <div className="lm-tool-group lm-tool-end"><button onClick={()=>instance?.fitView({padding:32,duration:300})}>전체 보기</button><button aria-pressed={tour>=0} className={tour>=0?'active':''} onClick={()=>setTour(t=>t<0?0:-1)}>사용법</button></div>
        </div>
        {tour>=0&&<div className="lm-tour"><div className="lm-tour-number">{tour+1} / 4</div><div className="lm-tour-body"><b>{steps[tour].title}</b><p>{steps[tour].body}</p></div><div className="lm-tour-actions"><button onClick={()=>focusConcept(steps[tour].node)}>해당 개념 보기</button><button className="lm-primary" onClick={()=>{const next=tour+1;if(next<4)focusConcept(steps[next].node);setTour(next<4?next:-1);}}>{tour===3?'완료':'다음'}</button><button className="lm-tour-close" aria-label="사용법 닫기" onClick={()=>setTour(-1)}>×</button></div></div>}
        <div className="lm-canvas">
          <ReactFlow key={activeId} nodes={nodes} edges={edges} nodeTypes={nodeTypes} onInit={setInstance} style={{colorScheme:'light'}} fitView fitViewOptions={{padding:32}} minZoom={0.25} maxZoom={1.8} deleteKeyCode={null}
            onNodeClick={(_,n)=>selectConcept(n.id)}
            onEdgeClick={(_,e)=>{setEdgeId(e.id);setSelectedId(null);}}
            onNodesChange={changes=>{
              const positions=changes.getByType('position');
              const dimensions=changes.getByType('dimensions');
              if(positions.length)editMap(activeId,m=>({...m,nodes:new NodeChangeset([...positions,...dimensions]).applyTo(m.nodes)}),false);
              else if(dimensions.length)setMaps(current=>current.map(m=>m.id===activeId?{...m,nodes:new NodeChangeset(dimensions).applyTo(m.nodes)}:m));
            }}
            onNodeDragStart={rememberField}
            onConnect={connection=>{if(connection.source===connection.target||map.edges.some(e=>e.source===connection.source&&e.target===connection.target))return;editMap(activeId,m=>({...m,edges:[...m.edges,{id:uid(),source:connection.source,target:connection.target,label:'관련 개념'}]}));setNotice('개념을 연결했습니다. 연결선을 누르면 관계를 바꿀 수 있습니다.');}}
            onDoubleClick={e=>{if(e.target.classList.contains('react-flow__pane'))addConcept(null,instance.screenToFlowPosition({x:e.clientX,y:e.clientY}));}}
            proOptions={{hideAttribution:false}}>
            <Background bgColor="#faf9f6" color="#dcd7cd" gap={24} size={1.2}/><Controls fitViewOptions={{padding:32}} showInteractive={false}/><MiniMap nodeColor={n=>MINIMAP_COLOR[n.data.kind]||MINIMAP_COLOR.concept} nodeStrokeColor={n=>n.id===selectedId?EDGE_COLOR.active:'transparent'} nodeStrokeWidth={3} maskColor="rgba(246,245,242,.7)" pannable zoomable/>
          </ReactFlow>
          {!map.nodes.length&&<div className="lm-empty-canvas">빈 공간을 더블클릭하거나 ‘개념 추가’를 눌러 시작하세요.</div>}
          {(selected||edge)&&<button className="lm-open-note" onClick={()=>setPane('note')}>{selected?`‘${selected.data.title}’ 노트 열기 →`:'선택한 연결 편집 →'}</button>}
        </div>
        <div className="lm-bottom"><span role="status">{notice||'카드 선택: 노트 열기 · 드래그: 이동 · 연결점 드래그: 관계 만들기 · 빈 곳 더블클릭: 개념 추가'}</span><span>{map.nodes.length} 개념 · {map.edges.length} 연결</span></div>
      </div>

      {/* ⑤ 우측: 개념 노트 / 연결 편집 */}
      <aside className="lm-inspector" aria-label="개념 상세 노트">
        <div className="lm-inspector-bar">
          <button className="lm-back" onClick={()=>setPane('map')}>← 지도</button>
          <span className="lm-inspector-label">{selected?'개념 노트':edge?'연결 편집':'노트'}</span>
          <button className={`lm-wide-toggle ${wideNote?'active':''}`} aria-pressed={wideNote} onClick={()=>setWideNote(v=>!v)} title="노트 패널 너비 바꾸기">{wideNote?'기본 너비':'넓게 보기'}</button>
        </div>
        {selected?<div className="lm-inspector-body">
          <div className="lm-inspector-heading"><span className={`lm-type-chip ${selected.data.kind}`}>{NODE_KINDS[selected.data.kind]}</span><span className={`lm-status-pill ${selected.data.status}`}><i aria-hidden="true"/>{LEARNING_STATUS[selected.data.status]}</span></div>
          <label className="lm-field"><span className="sr-only">개념 이름</span><textarea aria-label="개념 이름" className="lm-concept-title" rows={1} value={selected.data.title} maxLength={300} onFocus={rememberField} onChange={e=>updateConcept({title:e.target.value.replace(/\n/g,' ')},false)}/></label>
          <div className="lm-field"><span id="lm-status-label">학습 상태</span><div className="lm-status-picker" role="radiogroup" aria-labelledby="lm-status-label">{Object.entries(LEARNING_STATUS).map(([v,t])=><button key={v} role="radio" aria-checked={selected.data.status===v} className={`lm-status-option ${v} ${selected.data.status===v?'active':''}`} onClick={()=>updateConcept({status:v})}><i aria-hidden="true"/>{t}</button>)}</div></div>
          <label className="lm-field lm-field-inline"><span>카드 종류</span><select value={selected.data.kind} onChange={e=>updateConcept({kind:e.target.value})}>{Object.entries(NODE_KINDS).map(([v,t])=><option value={v} key={v}>{t}</option>)}</select></label>
          <label className="lm-field lm-note-field"><span>내 말로 설명 <small>{(selected.data.note||'').length.toLocaleString()}자</small></span><textarea rows={12} value={selected.data.note} maxLength={20000} placeholder="이 개념을 어떻게 이해했나요?" onFocus={rememberField} onChange={e=>updateConcept({note:e.target.value},false)}/></label>
          <label className="lm-field lm-question-field"><span>아직 모르는 것</span><textarea rows={4} value={selected.data.question} maxLength={20000} placeholder="다음 공부에서 답하고 싶은 질문" onFocus={rememberField} onChange={e=>updateConcept({question:e.target.value},false)}/></label>
          <section className="lm-source-box"><h3>근거와 자료</h3>
            {papers.length>0&&<label className="lm-field"><span>내 Papers에서 연결</span><select value={selected.data.paperId} onChange={e=>updateConcept({paperId:e.target.value})}><option value="">논문 선택</option>{papers.map(p=><option key={p.id} value={p.id}>{p.title||'제목 없는 논문'}</option>)}</select></label>}
            {linkedPaper&&<p className="lm-linked-paper">{linkedPaper.title}</p>}
            <label className="lm-field"><span>출처 · 논문 URL 또는 DOI</span><input value={selected.data.source} maxLength={2000} placeholder="논문 링크, DOI 또는 교재 이름" onFocus={rememberField} onChange={e=>updateConcept({source:e.target.value},false)}/></label>
            <label className="lm-field"><span>원문 위치</span><input value={selected.data.sourceLocation} maxLength={500} placeholder="예: p. 4, Figure 2" onFocus={rememberField} onChange={e=>updateConcept({sourceLocation:e.target.value},false)}/></label>
            {sourceUrl&&<a href={sourceUrl} target="_blank" rel="noopener noreferrer">출처 열기 ↗</a>}
          </section>
          <section className="lm-connections"><h3>연결된 개념 <small>{connected.length}</small></h3>{connected.map(e=>{const outgoing=e.source===selectedId;const n=map.nodes.find(n=>n.id===(outgoing?e.target:e.source));return <button key={e.id} onClick={()=>focusConcept(n.id)}><span className="lm-conn-rel">{outgoing?'→':'←'} {e.label||'관계 없음'}</span><span className="lm-conn-title">{n.data.title}</span></button>;})}{!connected.length&&<p>아직 연결이 없습니다.</p>}</section>
          <div className="lm-inspector-actions"><button className="lm-primary" onClick={()=>addConcept(selectedId)}>+ 연결된 개념 추가</button><button className="lm-delete" onClick={()=>{editMap(activeId,m=>removeConcept(m,selectedId));setSelectedId(null);setNotice('개념과 연결을 삭제했습니다. 실행 취소로 복구할 수 있습니다.');}}>개념 삭제</button></div>
        </div>:edge?<div className="lm-inspector-body">
          <div className="lm-edge-summary"><button onClick={()=>focusConcept(edge.source)}>{map.nodes.find(n=>n.id===edge.source)?.data.title}</button><span aria-hidden="true">↓ {edge.label||'관계'}</span><button onClick={()=>focusConcept(edge.target)}>{map.nodes.find(n=>n.id===edge.target)?.data.title}</button></div>
          <label className="lm-field"><span>관계 이름</span><input value={edge.label} maxLength={100} onFocus={rememberField} onChange={e=>editMap(activeId,m=>({...m,edges:m.edges.map(x=>x.id===edgeId?{...x,label:e.target.value}:x)}),false)}/></label>
          <p className="lm-help">선행 개념, 관련 개념, 비교 대상, 근거 등 연결의 의미를 적어 주세요.</p>
          <button className="lm-delete" onClick={()=>{editMap(activeId,m=>({...m,edges:m.edges.filter(e=>e.id!==edgeId)}));setEdgeId(null);}}>연결만 삭제</button>
        </div>:<div className="lm-inspector-empty"><span aria-hidden="true">◇</span><h3>개념을 선택해 보세요</h3><p>카드를 누르면 설명과 출처를 적을 수 있습니다. 연결선을 누르면 관계를 편집합니다.</p></div>}
      </aside>
    </div>
  </section>;
}
