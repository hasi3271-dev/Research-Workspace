"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import ImportExistingData from "./import-existing-data";
import LearningMap from "./learning-map";
import MobileToday from "./mobile-today";
import { localDay } from "../lib/mobile-todos";
import { DEFAULT_SELECTS, TABLES } from "../lib/data-model";
import { supabase } from "../lib/supabase";
import { groupTodosByDate } from "../lib/todo-order";
import { relativeTodoDay, todoDatePatch, canMoveTodo } from "../lib/todo-schedule";
import { workspaceGuides } from "../lib/workspace-guides";
import { createYearlyPlanItem, dateToMonth, monthToEndDate, monthToStartDate, normalizeYearlyPlan } from "../lib/project-plan";

const tabs = [
  ["dashboard", "Dashboard"],
  ["mobile", "폰 화면"],
  ["todos", "Todos"],
  ["memos", "Quick Memos"],
  ["projects", "Projects"],
  ["papers", "Papers"],
  ["notes", "Research Notes"],
  ["learning", "학습 지도"],
  ["star", "STAR Experiences"],
  ["portfolio", "Portfolio"],
  ["jobs", "Job Tracker"],
  ["calendar", "Calendar"],
  ["ai", "AI Assistant"],
  ["settings", "Settings"]
];

const monthNames = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const weekdays = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const todoFilters = ["all", "open", "completed"];
const projectStatusGroups = [
  ["Active", ["active", "planning"]],
  ["On Hold", ["paused", "blocked"]],
  ["Completed", ["completed"]],
  ["Archived", ["archived"]]
];
const projectAreas = ["All", "Research", "Career", "Development", "Personal"];
const paperStages = ["Idea", "In Progress", "Writing", "Submitted", "Revision", "Accepted", "Published", "Archived"];
const readingStages = ["읽을 예정", "읽는 중", "정리 완료"];
const paperKinds = [["", "미분류"], ["manuscript", "내 원고"], ["reference", "읽을 논문"]];
const recordTabs = { todo: "todos", project: "projects", paper: "papers", figure: "papers", note: "notes", experience: "star", portfolio: "portfolio" };
const recordNames = { todo: "할 일", project: "과제", paper: "논문", figure: "그림", note: "연구 노트", experience: "STAR 경험", portfolio: "포트폴리오" };
const noteSections = [["context", "무엇을 확인했나요?", "계산 조건, 읽은 문헌, 미팅에서 나온 질문 등"], ["finding", "결과·결정", "나중에 다시 찾아볼 핵심을 적어요."], ["evidence", "근거·원본 위치", "파일 경로, DOI, 그림 번호, 회의록 링크 등"], ["next", "다음 확인", "추가로 확인할 조건이나 다음 작업"]];
const noteText = values => [values.body, ...noteSections.map(([key, label]) => values[key]?.trim() && `${label}\n${values[key].trim()}`)].filter(Boolean).join("\n\n");
const noteTypes = ["All", "meeting", "research", "paper", "idea", "experiment", "feedback", "miscellaneous"];
const portfolioCategories = ["Research Project", "Publication", "Award", "Presentation / Seminar", "Education / Training", "Certification", "Development Project", "Other"];

const emptyWorkspace = {
  todos: [],
  projects: [],
  papers: [],
  paperFigures: [],
  notes: [],
  experiences: [],
  portfolioItems: []
};

const tableLoads = [
  ["projects", TABLES.projects, DEFAULT_SELECTS.projects, [["updated_at", { ascending: false }]]],
  ["papers", TABLES.papers, DEFAULT_SELECTS.papers, [["updated_at", { ascending: false }]]],
  ["paperFigures", TABLES.paperFigures, DEFAULT_SELECTS.paperFigures, [["sort_order", { ascending: true }], ["created_at", { ascending: true }]]],
  ["notes", TABLES.notes, DEFAULT_SELECTS.notes, [["is_pinned", { ascending: false }], ["updated_at", { ascending: false }]]],
  ["experiences", TABLES.experiences, DEFAULT_SELECTS.experiences, [["updated_at", { ascending: false }]]],
  ["portfolioItems", TABLES.portfolioItems, DEFAULT_SELECTS.portfolioItems, [["featured", { ascending: false }], ["sort_order", { ascending: true }], ["updated_at", { ascending: false }]]]
];

export default function Page() {
  const [tab, setTab] = useState("dashboard");
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [user, setUser] = useState(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [workspace, setWorkspace] = useState(emptyWorkspace);
  const [dataState, setDataState] = useState({ loading: false, error: null, loadedAt: null });
  const [editor, setEditor] = useState(null);
  const cardDrafts = useRef(new Map());
  const lastCards = useRef(new Map());
  useEffect(() => {
    cardDrafts.current.clear();
    lastCards.current.clear();
    setEditor(null);
  }, [user?.id]);
  const [globalQuery, setGlobalQuery] = useState("");
  const [saveState, setSaveState] = useState(null);
  const [learningOpened, setLearningOpened] = useState(false);

  useEffect(() => {
    try { setSidebarCollapsed(localStorage.getItem("research-workspace:sidebar-collapsed") === "true"); } catch {}
  }, []);

  const toggleSidebar = () => {
    const collapsed = !sidebarCollapsed;
    setSidebarCollapsed(collapsed);
    try { localStorage.setItem("research-workspace:sidebar-collapsed", String(collapsed)); } catch {}
  };

  useEffect(() => { if (tab === "learning") setLearningOpened(true); }, [tab]);

  useEffect(() => {
    const view = new URLSearchParams(window.location.search).get("view");
    if (view === "learning" || view === "mobile") setTab(view);
    if (view === "mobile") setSidebarCollapsed(true);
  }, []);

  const loadLearningMaps = useCallback(async () => {
    if (!supabase || !user?.id) return [];
    const { data, error } = await supabase.from(TABLES.notes)
      .select("id,metadata").eq("user_id", user.id)
      .contains("metadata", { kind: "learning_map" }).order("created_at");
    if (error) throw error;
    return (data || []).map(row => ({ ...row.metadata.learning_map, id: row.id }));
  }, [user?.id]);

  const saveLearningMap = useCallback(async map => {
    if (!supabase || !user?.id) throw new Error("Sign in required");
    const { error } = await supabase.from(TABLES.notes).upsert({
      id: map.id, user_id: user.id, title: map.title || "학습 지도", body: "개념과 근거를 연결한 학습 지도",
      note_type: "research", visibility: "private", tags: ["learning-map"],
      metadata: { kind: "learning_map", workspace_active: true, learning_map: map }
    });
    if (error) throw error;
  }, [user?.id]);

  const loadWorkspace = useCallback(async userId => {
    if (!supabase || !userId) return;

    setDataState({ loading: true, error: null, loadedAt: null });
    try {
      const nextWorkspace = await fetchWorkspaceData(userId);
      setWorkspace(nextWorkspace);
      setDataState({ loading: false, error: null, loadedAt: new Date() });
    } catch (error) {
      setWorkspace(emptyWorkspace);
      setDataState({ loading: false, error: error.message, loadedAt: null });
    }
  }, []);

  useEffect(() => {
    let mounted = true;

    if (!supabase) {
      setAuthLoading(false);
      setDataState({
        loading: false,
        error: "Supabase is not configured. Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY.",
        loadedAt: null
      });
      return;
    }

    supabase.auth.getUser().then(({ data, error }) => {
      if (!mounted) return;
      setUser(error ? null : data?.user || null);
      setAuthLoading(false);
    });

    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      setUser(session?.user || null);
    });

    return () => {
      mounted = false;
      listener?.subscription?.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (authLoading) return;
    if (!user?.id) {
      setWorkspace(emptyWorkspace);
      setDataState(state => ({ ...state, loading: false }));
      return;
    }

    loadWorkspace(user.id);
  }, [authLoading, loadWorkspace, user?.id]);

  const references = useMemo(() => buildReferences(workspace), [workspace]);
  const activeWorkspace = useMemo(() => toActiveWorkspace(workspace), [workspace]);
  const legacyCounts = useMemo(() => buildLegacyCounts(workspace, activeWorkspace), [workspace, activeWorkspace]);
  const activeReferences = useMemo(() => buildReferences(activeWorkspace), [activeWorkspace]);
  const counts = useMemo(() => buildCounts(activeWorkspace), [activeWorkspace]);
  const globalResults = useMemo(() => searchWorkspace(activeWorkspace, globalQuery), [activeWorkspace, globalQuery]);
  const viewState = {
    loading: authLoading || dataState.loading,
    error: dataState.error,
    signedIn: Boolean(user?.id),
    configured: Boolean(supabase),
    loadedAt: dataState.loadedAt
  };

  const openEditor = useCallback((type, record = null, defaults = {}) => {
    setSaveState(null);
    const next = { type, record, defaults };
    if (recordTabs[type]) {
      setTab(recordTabs[type]);
      lastCards.current.set(recordTabs[type], next);
    }
    setEditor(next);
  }, []);

  const saveRecord = useCallback(async (type, record, values) => {
    if (!supabase || !user?.id) throw new Error("You must be signed in before saving.");

    const { table, row } = buildSavePayload(type, record, values, user.id);
    const query = record?.id
      ? supabase.from(table).update(row).eq("id", record.id).eq("user_id", user.id).select().single()
      : supabase.from(table).insert(row).select().single();

    const { error } = await query;
    if (error) throw error;
    await loadWorkspace(user.id);
  }, [loadWorkspace, user?.id]);

  const autosaveMemo = useCallback(async (record, values) => {
    if (!supabase || !user?.id) throw new Error("You must be signed in before saving.");

    const { table, row } = buildSavePayload("memo", record, values, user.id);
    const query = record?.id
      ? supabase.from(table).update(row).eq("id", record.id).eq("user_id", user.id).select().single()
      : supabase.from(table).insert(row).select().single();
    const { data, error } = await query;
    if (error) throw error;

    setWorkspace(current => ({
      ...current,
      notes: record?.id
        ? current.notes.map(note => note.id === data.id ? data : note)
        : [data, ...current.notes]
    }));
    setDataState(current => ({ ...current, loadedAt: new Date() }));
    return data;
  }, [user?.id]);

  const deleteRecord = useCallback(async (type, record) => {
    if (!supabase || !user?.id || !record?.id) return false;
    if (!window.confirm(`Delete "${displayTitle(record, "this record")}"? This cannot be undone.`)) return false;

    setSaveState({ ok: true, message: "Deleting..." });
    const { table } = tableForEditorType(type);
    const { error } = await supabase.from(table).delete().eq("id", record.id).eq("user_id", user.id);
    if (error) {
      setSaveState({ ok: false, message: error.message });
      return false;
    }

    setEditor(null);
    await loadWorkspace(user.id);
    setSaveState({ ok: true, message: "Deleted." });
    return true;
  }, [loadWorkspace, user?.id]);

  // Date moves update only date fields, never the task's notes, links, status or priority.
  const moveTodos = useCallback(async (ids, date) => {
    if (!supabase || !user?.id) throw new Error("Sign in required");
    const uniqueIds = [...new Set(ids)];
    if (!uniqueIds.length) return [];
    const { data, error } = await supabase.from(TABLES.todos)
      .update(todoDatePatch(date)).eq("user_id", user.id).in("id", uniqueIds)
      .neq("status", "done").neq("status", "canceled").is("completed_at", null)
      .select("id,due_on,todo_date,updated_at");
    if (error) throw error;
    const moved = new Map((data || []).map(item => [item.id, item]));
    setWorkspace(current => ({
      ...current,
      todos: current.todos.map(item => moved.has(item.id) ? { ...item, ...moved.get(item.id) } : item)
    }));
    setDataState(current => ({ ...current, loadedAt: new Date() }));
    return [...moved.keys()];
  }, [user?.id]);

  const addMobileTodo = useCallback(async (title, date) => {
    if (!supabase || !user?.id) throw new Error("Sign in required");
    const { row } = buildSavePayload("todo", null, { title, date, priority: 3, category: "General" }, user.id);
    const { data, error } = await supabase.from(TABLES.todos).insert(row).select().single();
    if (error) throw error;
    setWorkspace(current => ({ ...current, todos: [...current.todos, data] }));
  }, [user?.id]);

  const toggleMobileTodo = useCallback(async (item, completed) => {
    if (!supabase || !user?.id) throw new Error("Sign in required");
    const { data, error } = await supabase.from(TABLES.todos)
      .update({ status: completed ? "done" : "open", completed_at: completed ? new Date().toISOString() : null })
      .eq("id", item.id).eq("user_id", user.id).select().single();
    if (error) throw error;
    setWorkspace(current => ({ ...current, todos: current.todos.map(todo => todo.id === data.id ? data : todo) }));
  }, [user?.id]);

  const inlineCard = (type, recordId = null, parentId = null) => {
    if (!editor || editor.type !== type || (editor.record?.id || null) !== recordId) return null;
    if (type === "figure" && parentId && (editor.record?.paper_id || editor.defaults?.paper_id) !== parentId) return null;
    const draftKey = JSON.stringify([type, recordId, recordId ? null : editor.defaults]);
    const discardDraft = () => {
      cardDrafts.current.delete(draftKey);
      if (lastCards.current.get(recordTabs[type]) === editor) lastCards.current.delete(recordTabs[type]);
      setEditor(current => current === editor ? null : current);
    };
    return <RecordEditor key={draftKey} editor={editor} refs={references} saveState={saveState} setSaveState={setSaveState} onSave={saveRecord}
      initialDraft={cardDrafts.current.get(draftKey)} onDraft={values => cardDrafts.current.set(draftKey, values)}
      onDelete={async (...args) => { if (await deleteRecord(...args)) discardDraft(); }} onClose={discardDraft}/>;
  };
  const tuckedCard = (type, visibleIds) => editor?.type === type && (!editor.record?.id || !visibleIds.includes(editor.record.id)) ? inlineCard(type, editor.record?.id || null) : null;
  const changeTab = key => {
    if (tab === key) return;
    setSaveState(null);
    setEditor(lastCards.current.get(key) || null);
    setTab(key);
  };

  return <div className={`app${sidebarCollapsed ? " sidebar-collapsed" : ""}`}>
    <aside className="sidebar">
      <button className="sidebarToggle" onClick={toggleSidebar} aria-expanded={!sidebarCollapsed} aria-controls="workspace-navigation" aria-label={sidebarCollapsed ? "메뉴 펼치기" : "메뉴 접기"} title={sidebarCollapsed ? "메뉴 펼치기" : "메뉴 접기"}>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16"/><path d={sidebarCollapsed ? "m13 9 3 3-3 3" : "m16 9-3 3 3 3"}/></svg>
        <span className="sidebarToggleLabel">{sidebarCollapsed ? "메뉴 펼치기" : "메뉴 접기"}</span>
      </button>
      <div id="workspace-navigation" className="sidebarContent" hidden={sidebarCollapsed}>
      <div className="brand">
        <div className="mark">R</div>
        <div>
          <b>Research Workspace</b>
          <span>PRIVATE RESEARCH APP</span>
        </div>
      </div>

      <nav aria-label="워크스페이스 메뉴">
        {tabs.map(([key, label]) =>
          <button key={key} className={tab === key ? "nav active" : "nav"} onClick={() => changeTab(key)}>{label}</button>
        )}
      </nav>

      <div className="sidebarFooter">
        <div className="privacy">{user?.email || "Not signed in"}</div>
        <div className="tiny">Supabase RLS protects user-owned data.</div>
      </div>
      </div>
    </aside>

    <main className={tab === "learning" ? "main main-learning" : tab === "mobile" ? "main main-mobile" : "main"}>
      <header>
        <div>
          <h1>{tabs.find(item => item[0] === tab)?.[1]}</h1>
          <p>Research, career, experience and AI workflow</p>
        </div>
        <button className="secondary" onClick={() => user?.id && loadWorkspace(user.id)} disabled={!user?.id || viewState.loading}>
          {viewState.loading ? "Loading..." : "Refresh"}
        </button>
      </header>

      <DataBanner state={viewState} counts={counts} saveState={saveState}/>

      {viewState.signedIn && tab !== "mobile" && <GlobalSearch query={globalQuery} setQuery={setGlobalQuery} results={globalResults} setTab={setTab} openEditor={openEditor}/>}

      {tab === "mobile" && <MobileToday key={user?.id || "guest"} items={workspace.todos} state={viewState} userId={user?.id}
        signInPanel={<ImportExistingData authOnly/>} onOpenPlanner={() => setTab("todos")}
        onAdd={addMobileTodo} onToggle={toggleMobileTodo} onMove={moveTodos}/>}
      {tab === "dashboard" && <a className="secondary phoneEntry" href="/?view=mobile">홈 화면 앱용 페이지 열기</a>}
      {tab === "dashboard" && <Dashboard data={activeWorkspace} allCounts={buildCounts(workspace)} counts={counts} refs={activeReferences} state={viewState} openEditor={openEditor}/>}
      {tab === "todos" && <Todos key={user?.id || "guest"} items={workspace.todos} refs={references} state={viewState} inlineCard={inlineCard} tuckedCard={tuckedCard} openEditor={openEditor} onMove={moveTodos} onToggle={toggleMobileTodo} editingTodoId={editor?.type === "todo" ? editor.record?.id : null}/>}
      {tab === "memos" && <Memos items={activeWorkspace.notes} state={viewState} onAutosave={autosaveMemo} onDelete={deleteRecord}/>}
      {tab === "projects" && <Projects data={activeWorkspace} refs={activeReferences} state={viewState} inlineCard={inlineCard} tuckedCard={tuckedCard} openEditor={openEditor}/>}
      {tab === "papers" && <Papers data={activeWorkspace} refs={activeReferences} state={viewState} inlineCard={inlineCard} tuckedCard={tuckedCard} openEditor={openEditor}/>}
      {tab === "notes" && <Notes items={activeWorkspace.notes} refs={activeReferences} state={viewState} inlineCard={inlineCard} tuckedCard={tuckedCard} openEditor={openEditor}/>}
      {tab === "learning" && authLoading && <div className="statePanel">로그인 상태 확인 중…</div>}
      {learningOpened && !authLoading && <div hidden={tab !== "learning"}><LearningMap key={user?.id || "demo"} userId={user?.id} papers={activeWorkspace.papers} loadMaps={loadLearningMaps} saveMap={saveLearningMap}/></div>}
      {tab === "star" && <Experiences data={activeWorkspace} refs={activeReferences} state={viewState} inlineCard={inlineCard} tuckedCard={tuckedCard} openEditor={openEditor}/>}
      {tab === "portfolio" && <Portfolio items={activeWorkspace.portfolioItems} refs={activeReferences} state={viewState} inlineCard={inlineCard} tuckedCard={tuckedCard} openEditor={openEditor}/>}
      {tab === "jobs" && <Jobs state={viewState}/>}
      {tab === "calendar" && <Calendar tasks={workspace.todos} state={viewState} openEditor={openEditor}/>}
      {tab === "ai" && <AI/>}
      {tab === "settings" && <Settings counts={counts} legacyCounts={legacyCounts} state={viewState} onImportComplete={() => user?.id && loadWorkspace(user.id)}/>}


    </main>
  </div>;
}

function Dashboard({ data, allCounts, counts, refs, state, openEditor }) {
  const today = todayIso();
  const weekEnd = addDays(today, 7);
  const researchNotes = data.notes.filter(note => !isQuickMemo(note));
  const openTodos = data.todos.filter(item => !isDone(item));
  const todayTodos = openTodos.filter(item => todoDate(item) === today);
  const overdueTodos = openTodos.filter(item => todoDate(item) && todoDate(item) < today);
  const weekTodos = openTodos.filter(item => todoDate(item) && todoDate(item) > today && todoDate(item) <= weekEnd);
  const papersNeedingAttention = data.papers.filter(item => !["published", "archived"].includes(item.status)).slice(0, 5);

  return <DataViewState state={state} isEmpty={allCounts.total === 0} emptyTitle="아직 표시할 데이터가 없습니다" emptyBody="로그인 후 Todo와 새로 작성한 연구 기록이 여기에 표시됩니다.">
    <section className="hero panel">
      <div>
        <span className="eyebrow">TODAY</span>
        <h2>{todayTodos.length}개 오늘 Todo</h2>
        <p>지연 {overdueTodos.length}개, 7일 내 마감 {weekTodos.length}개. Projects, Papers, Notes, Experiences, Portfolio는 새로 작성한 항목만 표시합니다.</p>
      </div>
      <button className="secondary" onClick={() => openEditor("todo", null, { due_on: today })}>＋ 할 일 추가</button>
    </section>

    <div className="three">
      <ActionPanel title="Today's Open Todos" items={todayTodos} empty="Nothing due today." render={item => <TaskLine key={item.id} item={item} onClick={() => openEditor("todo", item)}/>}/>
      <ActionPanel title="Overdue Todos" items={overdueTodos.slice(0, 8)} empty="No overdue todos." render={item => <TaskLine key={item.id} item={item} onClick={() => openEditor("todo", item)}/>}/>
      <ActionPanel title="This Week" items={weekTodos.slice(0, 8)} empty="No deadlines this week." render={item => <TaskLine key={item.id} item={item} onClick={() => openEditor("todo", item)}/>}/>
    </div>

    <div className="two">
      <section className="panel section">
        <SectionTitle title="진행 중 Projects" sub="새로 작성한 프로젝트 기준"/>
        <InlineEmpty items={data.projects} message="아직 등록한 프로젝트가 없습니다."/>
        {data.projects.filter(project => project.status === "active").slice(0, 5).map(project => <div className="projectRow clickable" key={project.id} onClick={() => openEditor("project", project)}>
          <div><b>{displayTitle(project, "Untitled project")}</b><span>{project.next_action || project.summary || "No next action recorded"}</span></div><strong>{progressValue(project.progress)}%</strong>
        </div>)}
      </section>
      <section className="panel section">
        <SectionTitle title="작성 중 Papers" sub="새로 작성한 논문 기록 기준"/>
        <InlineEmpty items={papersNeedingAttention} message="아직 등록한 논문이 없습니다."/>
        {papersNeedingAttention.map(paper => <ProgressRow key={paper.id} label={displayTitle(paper, "Untitled paper")} value={progressValue(paper.progress)} status={`${paperStage(paper)} | ${refs.figuresByPaper.get(paper.id)?.length || 0} figures`} onClick={() => openEditor("paper", paper)}/>)}
      </section>
    </div>

    <div className="grid4">
      <KPI label="Todos" value={allCounts.todos}/>
      <KPI label="Projects" value={counts.projects}/>
      <KPI label="Notes" value={counts.notes}/>
      <KPI label="Portfolio" value={counts.portfolioItems}/>
    </div>

    <div className="two">
      <section className="panel section">
        <SectionTitle title="최근 Research Notes" sub="새 기록 기준"/>
        <InlineEmpty items={researchNotes} message="아직 작성한 노트가 없습니다."/>
        {researchNotes.slice(0, 4).map(note => <CompactRecord key={note.id} title={displayTitle(note, "Untitled note")} meta={note.note_type || "research"} onClick={() => openEditor("note", note)}/>)}
      </section>
      <section className="panel section">
        <SectionTitle title="최근 STAR Experiences" sub="자기소개서와 면접 소재"/>
        <InlineEmpty items={data.experiences} message="아직 등록한 경험이 없습니다."/>
        {data.experiences.slice(0, 4).map(item => <CompactRecord key={item.id} title={displayTitle(item, "Untitled experience")} meta={item.category || item.role || "Experience"} onClick={() => openEditor("experience", item)}/>)}
      </section>
    </div>
  </DataViewState>;
}

function Todos({ inlineCard, tuckedCard, items, refs, state, openEditor, onMove, onToggle, editingTodoId }) {
  const [currentDay, setCurrentDay] = useState(todayIso);
  const [year, setYear] = useState(() => new Date().getFullYear());
  const [month, setMonth] = useState(() => new Date().getMonth());
  const [statusFilter, setStatusFilter] = useState("open");
  const [categoryFilter, setCategoryFilter] = useState("All");
  const [priorityFilter, setPriorityFilter] = useState("All");
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState([]);
  const [moveDate, setMoveDate] = useState(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(null);
  const lock = useRef(false);

  useEffect(() => {
    const refreshDay = () => setCurrentDay(todayIso());
    refreshDay();
    window.addEventListener("focus", refreshDay);
    document.addEventListener("visibilitychange", refreshDay);
    const timer = window.setInterval(refreshDay, 30_000);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", refreshDay);
      document.removeEventListener("visibilitychange", refreshDay);
    };
  }, []);

  const years = useMemo(() => availableYears([...items.map(todoDate), String(year), String(new Date().getFullYear() + 1)]), [items, year, currentDay]);
  const categories = useMemo(() => ["All", ...unique(items.map(todoCategory).filter(Boolean))], [items]);
  const filtered = items.filter(item => {
    const date = todoDate(item);
    const itemDate = date ? new Date(`${date}T00:00:00`) : null;
    if (itemDate && itemDate.getFullYear() !== Number(year)) return false;
    if (itemDate && itemDate.getMonth() !== month) return false;
    if (!itemDate && (Number(year) !== 1970 || month !== 0)) return false;
    if (statusFilter === "open" && isDone(item)) return false;
    if (statusFilter === "completed" && !isDone(item)) return false;
    if (categoryFilter !== "All" && todoCategory(item) !== categoryFilter) return false;
    if (priorityFilter !== "All" && String(item.priority || 3) !== priorityFilter) return false;
    return true;
  });
  const byDate = groupTodosByDate(filtered, todoDate, currentDay);
  const selectable = item => canMoveTodo(item) && item.id !== editingTodoId;
  const selectedIds = filtered.filter(item => selectable(item) && selected.includes(item.id)).map(item => item.id);
  const selectedSet = new Set(selectedIds);
  const tomorrow = relativeTodoDay(1);
  const ready = state.signedIn && !state.loading && !state.error;
  const clearSelection = () => { setSelected([]); setSelecting(false); setMoveDate(null); };
  function showDate(date) {
    const [y, m] = date.split("-").map(Number);
    setYear(y); setMonth(m - 1);
  }
  function addToday() {
    const date = todayIso();
    clearSelection();
    showDate(date);
    setStatusFilter("open");
    openEditor("todo", null, { due_on: date });
  }
  function toggleSelection(ids) {
    if (busy) return;
    setSelected(current => {
      const all = ids.every(id => current.includes(id));
      return all ? current.filter(id => !ids.includes(id)) : [...new Set([...current, ...ids])];
    });
  }
  async function move(ids, date) {
    if (!ready || lock.current || !ids.length) return;
    lock.current = true;
    setBusy(true);
    setNotice(null);
    try {
      const moved = await onMove(ids, date);
      if (!moved.length) throw new Error("이동 가능한 할 일이 없어요. Refresh 후 확인해 주세요.");
      setSelected(current => current.filter(id => !moved.includes(id)));
      if (moved.length === ids.length) {
        clearSelection();
        showDate(date);
        setNotice({ text: `${moved.length}개 할 일을 ${date.replaceAll("-", ".")}로 옮겼어요.` });
      } else {
        setNotice({ error: true, text: `${moved.length}개만 옮겼어요. 나머지는 상태를 다시 확인해 주세요.` });
      }
    } catch (error) {
      setNotice({ error: true, text: error.message || "날짜를 변경하지 못했어요. 다시 시도해 주세요." });
    } finally { lock.current = false; setBusy(false); }
  }
  async function toggleDone(item) {
    if (!ready || lock.current) return;
    lock.current = true; setBusy(true); setNotice(null);
    try { await onToggle(item, !isDone(item)); }
    catch (error) { setNotice({ error: true, text: error.message || "저장하지 못했어요." }); }
    finally { lock.current = false; setBusy(false); }
  }

  return <DataViewState state={state} isEmpty={false}>
    <section className="panel section plannerShell">
      <div className="workspaceToolbar">
        <SectionTitle title="Planner" sub="할 일을 오늘·내일로 바로 옮기거나 여러 개를 선택해 이동하세요."/>
        <div className="toolbarActions">
          <button className="secondary" disabled={busy} onClick={() => { clearSelection(); showDate(todayIso()); }}>오늘 보기</button>
          <button className="secondary" disabled={busy} aria-pressed={selecting} onClick={() => selecting ? clearSelection() : setSelecting(true)}>{selecting ? "선택 취소" : "여러 개 이동"}</button>
          <button className="secondary" disabled={busy} onClick={addToday}>＋ 할 일 추가</button>
        </div>
      </div>
      <div className="filterBar">
        <label><span>Year</span><select disabled={busy} value={year} onChange={event => { clearSelection(); setYear(Number(event.target.value)); }}>{years.map(item => <option key={item}>{item}</option>)}</select></label>
        <Segmented options={todoFilters} value={statusFilter} onChange={value => { if (!busy) { clearSelection(); setStatusFilter(value); } }}/>
        <label><span>Category</span><select disabled={busy} value={categoryFilter} onChange={event => { clearSelection(); setCategoryFilter(event.target.value); }}>{categories.map(item => <option key={item}>{item}</option>)}</select></label>
        <label><span>Priority</span><select disabled={busy} value={priorityFilter} onChange={event => { clearSelection(); setPriorityFilter(event.target.value); }}>{["All", "1", "2", "3", "4", "5"].map(item => <option key={item}>{item}</option>)}</select></label>
      </div>
      <div className="monthTabs">
        {monthNames.map((name, index) => <button key={name} disabled={busy} className={month === index ? "active" : ""} onClick={() => { clearSelection(); setMonth(index); }}>{name.slice(0, 3)}</button>)}
      </div>
    </section>

    {notice && <div className={`todoNotice${notice.error ? " error" : ""}`} role={notice.error ? "alert" : "status"}>{notice.text}</div>}
    {selecting && <div className="panel todoMoveBar" aria-label="선택한 할 일 이동">
      <strong>{selectedIds.length}개 선택</strong>
      <div className="todoMoveActions">
        <button type="button" className="secondary" disabled={!selectedIds.length || busy} onClick={() => move(selectedIds, relativeTodoDay(0))}>오늘로</button>
        <button type="button" className="primary" disabled={!selectedIds.length || busy} onClick={() => move(selectedIds, relativeTodoDay(1))}>내일로</button>
        <input aria-label="옮길 날짜" type="date" value={moveDate ?? currentDay} disabled={busy} onChange={event => setMoveDate(event.target.value)}/>
        <button type="button" className="secondary" disabled={!selectedIds.length || busy || moveDate === ""} onClick={() => move(selectedIds, moveDate ?? todayIso())}>날짜로 이동</button>
      </div>
      <small>미완료 할 일의 날짜만 변경됩니다.</small>
    </div>}

    {tuckedCard("todo", filtered.map(item => item.id))}
    <div className="timeline">
      {byDate.length === 0 && <StatePanel title="No todos in this view" body="Change filters or add a todo for this month."/>}
      {byDate.map(([date, dayItems]) => {
        const dayIds = dayItems.filter(selectable).map(item => item.id);
        return <section className="panel dayGroup" key={date}>
          <div className="todoDayHead">
            <button className="dayHeader" disabled={busy} onClick={() => openEditor("todo", null, { due_on: date })}>
              <span><b>{formatDay(date)}</b><small>{formatWeekday(date)}</small></span>
              <strong>{dayItems.filter(item => !isDone(item)).length} open</strong>
            </button>
            {selecting && dayIds.length > 0 && <button className="todoDaySelect" disabled={busy} onClick={() => toggleSelection(dayIds)} aria-pressed={dayIds.every(id => selectedSet.has(id))}>{dayIds.every(id => selectedSet.has(id)) ? "선택 해제" : "이 날짜 전체 선택"}</button>}
          </div>
          {dayItems.map(item => <div key={item.id}>{inlineCard("todo", item.id) || <div className={`task todoTask clickable${isDone(item) ? " done" : ""}${selectedSet.has(item.id) ? " todoSelected" : ""}`} onClick={() => { if (!busy) selecting ? selectable(item) && toggleSelection([item.id]) : openEditor("todo", item); }}>
            {selecting ? <input className="todoSelectCheck" type="checkbox" aria-label={`${displayTitle(item, "할 일")} 선택`} checked={selectedSet.has(item.id)} disabled={busy || !selectable(item)} onClick={event => event.stopPropagation()} onChange={() => toggleSelection([item.id])}/>
            : <button className="check" aria-label={`${displayTitle(item, "할 일")} ${isDone(item) ? "완료 해제" : "완료"}`} disabled={busy} onClick={event => { event.stopPropagation(); toggleDone(item); }}>{isDone(item) ? "✓" : ""}</button>}
            <b>{displayTitle(item, "Untitled todo")}</b>
            <small>{todoCategory(item)} | P{item.priority || 3} {refs.projectMap.get(item.project_id)?.title ? `| ${refs.projectMap.get(item.project_id).title}` : ""}</small>
            {!selecting && canMoveTodo(item) && <div className="todoQuickMoves" onClick={event => event.stopPropagation()}>
              {date !== currentDay && <button type="button" disabled={busy} onClick={() => move([item.id], relativeTodoDay(0))} aria-label={`${displayTitle(item, "할 일")} 오늘로 이동`}>오늘로</button>}
              {date !== tomorrow && <button type="button" disabled={busy} onClick={() => move([item.id], relativeTodoDay(1))} aria-label={`${displayTitle(item, "할 일")} 내일로 이동`}>내일로 →</button>}
            </div>}
          </div>}</div>)}
        </section>;
      })}
    </div>
  </DataViewState>;
}

function Projects({ inlineCard, tuckedCard, data, refs, state, openEditor }) {
  const [area, setArea] = useState("All");
  const filtered = data.projects.filter(project => area === "All" || projectArea(project) === area);

  return <DataViewState state={state} isEmpty={false}>
    <section className="panel section">
      <div className="workspaceToolbar">
        <SectionTitle title="Projects by Status" sub="Active work, held ideas and completed records"/>
        <button className="secondary" onClick={() => openEditor("project")}>＋ 과제 추가</button>
      </div>
      <div className="filterBar">
        <label><span>Area</span><select value={area} onChange={event => setArea(event.target.value)}>{projectAreas.map(item => <option key={item}>{item}</option>)}</select></label>
      </div>
    </section>
    {tuckedCard("project", filtered.map(item => item.id))}
    {projectStatusGroups.map(([label, statuses]) => {
      const groupItems = filtered.filter(project => statuses.includes(project.status || "planning"));
      return <section className="panel section" key={label}>
        <SectionTitle title={label} sub={`${groupItems.length} projects`}/>
        <div className="cards">
          {groupItems.map(project => <div key={project.id} className="recordSlot">{inlineCard("project", project.id) || <ProjectCard project={project} data={data} refs={refs} openEditor={openEditor}/>}</div>)}
        </div>
        <InlineEmpty items={groupItems} message="No projects in this group."/>
      </section>;
    })}
  </DataViewState>;
}

function Papers({ inlineCard, tuckedCard, data, refs, state, openEditor }) {
  const [kind, setKind] = useState("all");
  const [project, setProject] = useState("");
  const papers = data.papers.filter(item => (kind === "all" || paperKind(item) === kind) && (!project || item.project_id === project));
  const papersByStage = groupByStage(papers, item => paperKind(item) ? paperStage(item) : "미분류", [...paperStages, ...readingStages, "미분류"]).filter(([, items]) => items.length);

  return <DataViewState state={state} isEmpty={false}>
    <section className="panel section">
      <div className="workspaceToolbar">
        <SectionTitle title="논문·문헌" sub="내 원고의 진행과 참고 문헌의 읽기 상태를 따로 보기"/>
        <div className="toolbarActions">
          <button className="secondary" onClick={() => openEditor("paper", null, { paper_kind: "manuscript" })}>＋ 내 원고 추가</button>
          <button className="secondary" onClick={() => openEditor("paper", null, { paper_kind: "reference" })}>＋ 읽을 논문 추가</button>
        </div>
      </div>
      <div className="filterBar">
        <SelectField label="논문 구분" value={kind} onChange={setKind} options={[["all", "전체"], ...paperKinds]}/>
        <SelectField label="프로젝트" value={project} onChange={setProject} options={[["", "전체"], ...refs.projects.map(item => [item.id, displayTitle(item, "Project")])]}/>
      </div>
      {/* 논문이 아예 없을 때와 필터 결과가 없을 때 문구를 구분 */}
      <InlineEmpty items={papers} message={data.papers.length ? "이 조건에 맞는 논문이 없어." : "아직 기록한 논문이 없어. 위 버튼으로 내 원고나 읽을 논문을 추가해."}/>
    </section>
    {tuckedCard("paper", papers.map(item => item.id))}
    {papersByStage.map(([stage, papers]) => <section className="panel section" key={stage}>
      {/* 단계 이름만으로는 원고 단계인지 읽기 단계인지 헷갈리므로 구분을 함께 표시 */}
      <SectionTitle title={stage} sub={`${stage === "미분류" ? "기존 기록" : readingStages.includes(stage) ? "읽을 논문" : "원고 진행"} · ${papers.length}편`}/>
      <div className="cards">
        {papers.map(paper => <div key={paper.id} className="recordSlot">{inlineCard("paper", paper.id) || <PaperCard paper={paper} data={data} refs={refs} openEditor={openEditor} inlineCard={inlineCard}/>}</div>)}
      </div>
      <InlineEmpty items={papers} message="No papers in this stage."/>
    </section>)}
  </DataViewState>;
}

function Notes({ inlineCard, tuckedCard, items, refs, state, openEditor }) {
  const [search, setSearch] = useState("");
  const [type, setType] = useState("All");
  const [project, setProject] = useState("All");
  const [paper, setPaper] = useState("All");
  const researchItems = items.filter(note => !isQuickMemo(note));
  const filtered = researchItems.filter(note => {
    if (type !== "All" && normalizedNoteType(note) !== type) return false;
    if (project !== "All" && note.project_id !== project) return false;
    if (paper !== "All" && note.paper_id !== paper) return false;
    return textMatches(note, search, ["title", "body", "note_type"]);
  });
  const grouped = groupByValue(filtered, note => dateKey(note.updated_at || note.created_at));

  return <DataViewState state={state} isEmpty={false}>
    <section className="panel section">
      <div className="workspaceToolbar">
        <SectionTitle title="Research Notes" sub="Search and classify notes by type and relationship"/>
        <button className="secondary" onClick={() => openEditor("note")}>＋ 연구 노트 추가</button>
      </div>
      <div className="filterBar">
        <label><span>Search</span><input value={search} onChange={event => setSearch(event.target.value)} placeholder="Search notes"/></label>
        <label><span>Type</span><select value={type} onChange={event => setType(event.target.value)}>{noteTypes.map(item => <option key={item}>{item}</option>)}</select></label>
        <label><span>Project</span><select value={project} onChange={event => setProject(event.target.value)}><option>All</option>{refs.projects.map(item => <option key={item.id} value={item.id}>{displayTitle(item, "Project")}</option>)}</select></label>
        <label><span>Paper</span><select value={paper} onChange={event => setPaper(event.target.value)}><option>All</option>{refs.papers.map(item => <option key={item.id} value={item.id}>{displayTitle(item, "Paper")}</option>)}</select></label>
      </div>
    </section>
    {tuckedCard("note", filtered.map(item => item.id))}
    {grouped.map(([date, notes]) => <section className="panel section" key={date}>
      <SectionTitle title={date} sub={`${notes.length} notes`}/>
      <div className="cards">
        {notes.map(note => <div key={note.id} className="recordSlot">{inlineCard("note", note.id) || <article className="card noteCard clickable" onClick={() => openEditor("note", note)}>
          <div className="cardTop"><div><span className="eyebrow">{normalizedNoteType(note)}</span><h3>{displayTitle(note, "Untitled note")}</h3></div>
            <button className="secondary noteEdit" type="button" aria-label={`${displayTitle(note, "노트")} 수정`} onClick={event => { event.stopPropagation(); openEditor("note", note); }}>수정</button>
          </div><p>{note.body || "No note body recorded."}</p>
          <div className="metaLine"><span>{refs.projectMap.get(note.project_id)?.title || "No project"}</span><span>{refs.paperMap.get(note.paper_id)?.title || "No paper"}</span>{(note.tags || []).slice(0, 2).map(tag => <span key={tag}>{tag}</span>)}</div>
        </article>}</div>)}
      </div>
    </section>)}
  </DataViewState>;
}

function Memos({ items, state, onAutosave, onDelete }) {
  const memos = items.filter(isQuickMemo);
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState(null);
  const [draft, setDraft] = useState({ title: "", body: "" });
  const [saveStatus, setSaveStatus] = useState("Start typing");
  const initializedRef = useRef(false);
  const recordRef = useRef(null);
  const draftRef = useRef(draft);
  const lastSavedRef = useRef("");
  const savingRef = useRef(false);
  const pendingRef = useRef(false);
  const selectionTokenRef = useRef(0);

  const selectMemo = useCallback(memo => {
    selectionTokenRef.current += 1;
    recordRef.current = memo;
    const nextDraft = { title: memo?.title || "", body: memo?.body || "" };
    draftRef.current = nextDraft;
    lastSavedRef.current = memoSignature(nextDraft);
    setSelectedId(memo.id);
    setDraft(nextDraft);
    setSaveStatus("Saved");
  }, []);

  const startNewMemo = useCallback(() => {
    selectionTokenRef.current += 1;
    recordRef.current = null;
    const nextDraft = { title: "", body: "" };
    draftRef.current = nextDraft;
    lastSavedRef.current = "";
    setSelectedId(`new-${selectionTokenRef.current}`);
    setDraft(nextDraft);
    setSaveStatus("Start typing");
  }, []);

  const persistMemo = useCallback(async function persistCurrentMemo() {
    const values = draftRef.current;
    const signature = memoSignature(values);
    if (!values.title.trim() && !values.body.trim()) {
      setSaveStatus(recordRef.current ? "Memo cannot be empty" : "Start typing");
      return !recordRef.current;
    }
    if (signature === lastSavedRef.current) return true;
    if (savingRef.current) {
      pendingRef.current = true;
      return false;
    }

    savingRef.current = true;
    pendingRef.current = false;
    const token = selectionTokenRef.current;
    const record = recordRef.current;
    let saveSucceeded = false;
    setSaveStatus("Saving...");
    try {
      const saved = await onAutosave(record, values);
      saveSucceeded = true;
      if (token === selectionTokenRef.current) {
        recordRef.current = saved;
        lastSavedRef.current = signature;
        setSelectedId(saved.id);
        setSaveStatus("Saved");
      }
      return true;
    } catch (error) {
      if (token === selectionTokenRef.current) setSaveStatus(`Save failed: ${error.message}`);
      return false;
    } finally {
      savingRef.current = false;
      if (saveSucceeded && (pendingRef.current || memoSignature(draftRef.current) !== lastSavedRef.current)) {
        pendingRef.current = false;
        setTimeout(persistCurrentMemo, 0);
      }
    }
  }, [onAutosave]);

  useEffect(() => {
    if (initializedRef.current || state.loading || !state.signedIn) return;
    initializedRef.current = true;
    if (memos.length > 0) selectMemo(memos[0]);
    else startNewMemo();
  }, [memos, selectMemo, startNewMemo, state.loading, state.signedIn]);

  useEffect(() => {
    draftRef.current = draft;
    const signature = memoSignature(draft);
    if (signature === lastSavedRef.current) return;
    if (!draft.title.trim() && !draft.body.trim()) {
      setSaveStatus(recordRef.current ? "Memo cannot be empty" : "Start typing");
      return;
    }
    setSaveStatus("Unsaved changes");
    const timer = setTimeout(persistMemo, 700);
    return () => clearTimeout(timer);
  }, [draft, persistMemo]);

  const filtered = memos.filter(memo => textMatches(memo, search, ["title", "body"]));
  const updateDraft = (key, value) => setDraft(current => ({ ...current, [key]: value }));
  const createNewMemo = async () => {
    if (await persistMemo()) startNewMemo();
  };
  const openMemo = async memo => {
    if (await persistMemo()) selectMemo(memo);
  };
  const removeCurrentMemo = async () => {
    const record = recordRef.current;
    if (!record?.id) {
      startNewMemo();
      return;
    }
    const deleted = await onDelete("memo", record);
    if (deleted) startNewMemo();
  };

  return <DataViewState state={state} isEmpty={false}>
    <section className="memoWorkspace">
      <aside className="panel memoList">
        <div className="memoListHead"><b>Quick Memos</b><button className="primary" onClick={createNewMemo}>+ New</button></div>
        <input className="memoSearch" value={search} onChange={event => setSearch(event.target.value)} placeholder="Search memos"/>
        <div className="memoListItems">
          {filtered.map(memo => <button key={memo.id} className={selectedId === memo.id ? "active" : ""} onClick={() => openMemo(memo)}>
            <b>{displayTitle(memo, "Untitled memo")}</b>
            <span>{memo.body || "Empty memo"}</span>
          </button>)}
          {filtered.length === 0 && <p>{search ? "No matching memos." : "No saved memos yet."}</p>}
        </div>
      </aside>
      <article className="panel memoDocument">
        <div className="memoDocumentBar">
          <span className={saveStatus.startsWith("Save failed") ? "error" : ""}>{saveStatus}</span>
          <button className="danger" onClick={removeCurrentMemo}>Delete</button>
        </div>
        <input className="memoTitle" value={draft.title} onChange={event => updateDraft("title", event.target.value)} placeholder="Untitled" aria-label="Memo title"/>
        <textarea className="memoBody" value={draft.body} onChange={event => updateDraft("body", event.target.value)} placeholder="Type anything..." aria-label="Memo body"/>
      </article>
    </section>
  </DataViewState>;
}

function Experiences({ inlineCard, tuckedCard, data, refs, state, openEditor }) {
  const [year, setYear] = useState("All");
  const [month, setMonth] = useState("All");
  const [category, setCategory] = useState("All");
  const [skill, setSkill] = useState("All");
  const [project, setProject] = useState("All");
  const years = availableYears(data.experiences.map(experienceDate));
  const categories = ["All", ...unique(data.experiences.map(item => item.category).filter(Boolean))];
  const skills = ["All", ...unique(data.experiences.flatMap(experienceSkills))];
  const filtered = data.experiences.filter(item => {
    const date = experienceDate(item);
    if (year !== "All" && String(new Date(`${date}T00:00:00`).getFullYear()) !== String(year)) return false;
    if (month !== "All" && new Date(`${date}T00:00:00`).getMonth() !== Number(month)) return false;
    if (category !== "All" && item.category !== category) return false;
    if (skill !== "All" && !experienceSkills(item).includes(skill)) return false;
    if (project !== "All" && item.project_id !== project) return false;
    return true;
  });
  const byYear = groupTimeline(filtered, experienceDate);

  return <DataViewState state={state} isEmpty={false}>
    <section className="panel section">
      <div className="workspaceToolbar">
        <SectionTitle title="Experience Timeline" sub="Chronological STAR archive for interviews and applications"/>
        <button className="secondary" onClick={() => openEditor("experience", null, { occurred_on: todayIso() })}>＋ 경험 추가</button>
      </div>
      <div className="filterBar">
        <label><span>Year</span><select value={year} onChange={event => setYear(event.target.value)}><option>All</option>{years.map(item => <option key={item}>{item}</option>)}</select></label>
        <label><span>Month</span><select value={month} onChange={event => setMonth(event.target.value)}><option>All</option>{monthNames.map((name, index) => <option key={name} value={index}>{name}</option>)}</select></label>
        <label><span>Category</span><select value={category} onChange={event => setCategory(event.target.value)}>{categories.map(item => <option key={item}>{item}</option>)}</select></label>
        <label><span>Skill</span><select value={skill} onChange={event => setSkill(event.target.value)}>{skills.map(item => <option key={item}>{item}</option>)}</select></label>
        <label><span>Project</span><select value={project} onChange={event => setProject(event.target.value)}><option>All</option>{refs.projects.map(item => <option key={item.id} value={item.id}>{displayTitle(item, "Project")}</option>)}</select></label>
      </div>
    </section>
    {tuckedCard("experience", filtered.map(item => item.id))}
    <TimelineArchive grouped={byYear} renderItem={item => <div key={item.id} className="recordSlot">{inlineCard("experience", item.id) || <ExperienceCard item={item} refs={refs} openEditor={openEditor}/>}</div>}/>
  </DataViewState>;
}

function Portfolio({ inlineCard, tuckedCard, items, refs, state, openEditor }) {
  const [year, setYear] = useState("All");
  const [category, setCategory] = useState("All");
  const years = availableYears(items.map(portfolioDateOrYear));
  const categories = ["All", ...unique([...portfolioCategories, ...items.map(portfolioCategory).filter(Boolean)])];
  const filtered = items.filter(item => {
    if (year !== "All" && String(portfolioYear(item)) !== String(year)) return false;
    if (category !== "All" && portfolioCategory(item) !== category) return false;
    return true;
  });
  const byYear = groupByValue(filtered, item => portfolioYear(item), "desc");

  return <DataViewState state={state} isEmpty={false}>
    <section className="panel section">
      <div className="workspaceToolbar">
        <SectionTitle title="Portfolio Archive" sub="Achievements, outputs and evidence by year"/>
        <button className="secondary" onClick={() => openEditor("portfolio", null, { year: new Date().getFullYear() })}>＋ 성과 추가</button>
      </div>
      <div className="filterBar">
        <label><span>Year</span><select value={year} onChange={event => setYear(event.target.value)}><option>All</option>{years.map(item => <option key={item}>{item}</option>)}</select></label>
        <label><span>Category</span><select value={category} onChange={event => setCategory(event.target.value)}>{categories.map(item => <option key={item}>{item}</option>)}</select></label>
      </div>
    </section>
    {tuckedCard("portfolio", filtered.map(item => item.id))}
    {byYear.map(([yearKey, yearItems]) => <section className="panel section" key={yearKey}>
      <SectionTitle title={String(yearKey)} sub={`${yearItems.length} portfolio items`}/>
      {groupByValue(yearItems, portfolioCategory).map(([categoryKey, categoryItems]) => <div className="portfolioGroup" key={categoryKey}>
        <h4>{categoryKey}</h4>
        <div className="cards">
          {categoryItems.map(item => <div key={item.id} className="recordSlot">{inlineCard("portfolio", item.id) || <PortfolioCard item={item} refs={refs} openEditor={openEditor}/>}</div>)}
        </div>
      </div>)}
    </section>)}
  </DataViewState>;
}

function Jobs({ state }) {
  return <DataViewState state={state} isEmpty={false}>
    <div className="panel tableWrap">
      <div className="tableHead"><span>Company</span><span>Role</span><span>Stage</span><span>Deadline</span></div>
      <div className="tableRow"><b>No Supabase job table</b><span>Job tracker data has not been modeled yet.</span><span className="badge">Placeholder</span><span>TBD</span></div>
    </div>
  </DataViewState>;
}

function Calendar({ tasks, state, openEditor }) {
  const [visibleDate, setVisibleDate] = useState(new Date());
  const month = useMemo(() => buildCalendarMonth(visibleDate), [visibleDate]);

  return <DataViewState state={state} isEmpty={tasks.length === 0} emptyTitle="No todos for the calendar" emptyBody="Todos with due dates will appear on the calendar." emptyAction={<button className="secondary" onClick={() => openEditor("todo", null, { due_on: todayIso() })}>＋ 할 일 추가</button>}>
    <section className="panel section">
      <div className="workspaceToolbar">
        <SectionTitle title={`${monthNames[visibleDate.getMonth()]} ${visibleDate.getFullYear()}`} sub="Same Supabase todos as the Planner"/>
        <div className="toolbarActions"><button className="secondary" onClick={() => setVisibleDate(addMonths(visibleDate, -1))}>Previous</button><button className="secondary" onClick={() => setVisibleDate(addMonths(visibleDate, 1))}>Next</button></div>
      </div>
    </section>
    <section className="panel calendar">
      {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map(day => <b className="dow" key={day}>{day}</b>)}
      {month.cells.map((day, index) => day === null
        ? <div className="cal muted" key={`blank-${index}`}/>
        : <button className="cal" key={day} onClick={() => openEditor("todo", null, { due_on: `${month.yearMonth}-${String(day).padStart(2, "0")}` })}>
          <strong>{day}</strong>
          {tasks.filter(item => todoDate(item) === `${month.yearMonth}-${String(day).padStart(2, "0")}`).map(item => <span className={isDone(item) ? "event done" : "event"} key={item.id} onClick={event => {
            event.stopPropagation();
            openEditor("todo", item);
          }}>{displayTitle(item, "Untitled todo")}</span>)}
        </button>)}
    </section>
  </DataViewState>;
}

function AI() {
  return <div className="aiGrid">
    <AIBox title="Paper Summary" desc="A future workflow can summarize research papers and extract aims, methods, evidence and next actions." action="Analyze PDF"/>
    <AIBox title="STAR to Cover Letter" desc="A future workflow can transform saved STAR experiences into role-specific cover letter material." action="Draft Text"/>
    <AIBox title="Research Writing" desc="A future workflow can help draft figure captions, discussion sections and research emails." action="Write Draft"/>
  </div>;
}

function Settings({ counts, legacyCounts, state, onImportComplete }) {
  return <>
    <section className="panel section">
      <SectionTitle title="Architecture" sub="Authenticated private workspace"/>
      <div className="arch">
        <div><b>Next.js App</b><span>Workspace UI</span></div>
        <div className="arrow">-&gt;</div>
        <div><b>Supabase Auth</b><span>Current user session</span></div>
        <div className="arrow">-&gt;</div>
        <div><b>PostgreSQL + RLS</b><span>User-owned records</span></div>
      </div>
      <p className="mutedText">The UI reads only authenticated Supabase rows for the current user. Imports preserve source metadata and never overwrite existing rows.</p>
    </section>

    <section className="panel section">
      <SectionTitle title="현재 작업 공간 Row Counts" sub={state.loadedAt ? `Last refreshed ${state.loadedAt.toLocaleTimeString()}` : "Todo는 전체 보존, 나머지는 새로 작성한 active 항목 기준"}/>
      <div className="importPreview">
        <PreviewStat label="Todos" value={counts.todos}/>
        <PreviewStat label="Portfolio Items" value={counts.portfolioItems}/>
        <PreviewStat label="Papers" value={counts.papers}/>
        <PreviewStat label="Figures" value={counts.paperFigures}/>
        <PreviewStat label="Notes" value={counts.notes}/>
        <PreviewStat label="Projects" value={counts.projects}/>
        <PreviewStat label="Experiences" value={counts.experiences}/>
        <PreviewStat label="Total" value={counts.total}/>
      </div>
    </section>

    <section className="panel section">
      <SectionTitle title="보존된 레거시 데이터" sub="삭제하지 않고 Supabase에 보존되어 있으며, 기본 화면에서는 숨김 처리됩니다."/>
      <div className="importPreview">
        <PreviewStat label="Projects" value={legacyCounts.projects}/>
        <PreviewStat label="Papers" value={legacyCounts.papers}/>
        <PreviewStat label="Figures" value={legacyCounts.paperFigures}/>
        <PreviewStat label="Notes" value={legacyCounts.notes}/>
        <PreviewStat label="Experiences" value={legacyCounts.experiences}/>
        <PreviewStat label="Portfolio Items" value={legacyCounts.portfolioItems}/>
        <PreviewStat label="Todos Hidden" value={0}/>
        <PreviewStat label="Total Preserved" value={legacyCounts.total}/>
      </div>
      <p className="mutedText">복구가 필요하면 Supabase에서 `source_file`, `source_key`, `raw_data`가 보존된 레코드를 다시 active로 표시하는 방식으로 되돌릴 수 있습니다. Todo 테이블은 이 분리 대상에서 제외했습니다.</p>
    </section>

    <ImportExistingData onImportComplete={onImportComplete}/>
  </>;
}

function ProjectCard({ project, data, refs, openEditor }) {
  const relatedTodos = data.todos.filter(item => item.project_id === project.id);
  const relatedPapers = data.papers.filter(item => item.project_id === project.id);
  const relatedNotes = data.notes.filter(item => item.project_id === project.id);
  const relatedExperiences = data.experiences.filter(item => item.project_id === project.id);
  const yearlyPlan = projectYearlyPlan(project);

  return <article className="card clickable" onClick={() => openEditor("project", project)}>
    <div className="cardTop"><div><span className="eyebrow">{projectArea(project)}</span><h3>{displayTitle(project, "Untitled project")}</h3></div><strong>{progressValue(project.progress)}%</strong></div>
    <div className="progress"><i style={{ width: `${progressValue(project.progress)}%` }}/></div>
    <div className="projectPeriod"><span>{formatProjectPeriod(project)}</span>{project.metadata?.organization && <span>{project.metadata.organization}</span>}</div>
    <p>{project.summary || project.metadata?.project_content || "No project overview recorded."}</p>
    <p><b>Next:</b> {project.next_action || project.summary || "No next action recorded"}</p>
    {yearlyPlan.length > 0 && <div className="yearPlanPreview">
      {yearlyPlan.map(year => <div key={year.id}>
        <span><b>{year.label}</b><small>{formatMonthRange(year.start_month, year.end_month)}</small></span>
        <span>{year.objective || year.activities || "Plan details not recorded"}</span>
        <strong>{year.progress}%</strong>
      </div>)}
    </div>}
    <div className="metaLine"><span>{relatedTodos.length} todos</span><span>{relatedPapers.length} papers</span><span>{relatedNotes.length} notes</span><span>{relatedExperiences.length} experiences</span></div>
    <div className="activityList">
      {recentActivity([project, ...relatedTodos, ...relatedPapers, ...relatedNotes, ...relatedExperiences]).slice(0, 3).map(item => <span key={`${item.id}-${item.updated_at}`}>{displayTitle(item, "Activity")} updated {dateKey(item.updated_at || item.created_at)}</span>)}
    </div>
  </article>;
}

function PaperCard({ paper, data, refs, openEditor, inlineCard = () => null }) {
  const figures = refs.figuresByPaper.get(paper.id) || [];
  const todos = data.todos.filter(item => item.paper_id === paper.id);
  const notes = data.notes.filter(item => item.paper_id === paper.id);
  const kind = paperKind(paper);                 // "manuscript" | "reference" | ""(미분류)
  const isReference = kind === "reference";
  const kindLabel = (paperKinds.find(([value]) => value === kind) || [, "미분류"])[1];

  return <article className="card clickable" onClick={() => openEditor("paper", paper)}>
    {/* 구분 태그(내 원고/읽을 논문/미분류) + 단계. 참고 문헌에는 진행률 대신 읽기 단계만 */}
    <div className="cardTop"><div>
      <span className="eyebrow"><span className={`kindTag ${kind || "unsorted"}`}>{kindLabel}</span>{paperStage(paper)}</span>
      <h3>{displayTitle(paper, "Untitled paper")}</h3>
    </div>{!isReference && <strong>{progressValue(paper.progress)}%</strong>}</div>
    {!isReference && <div className="progress"><i style={{ width: `${progressValue(paper.progress)}%` }}/></div>}
    <p className="cardSummary">{paper.abstract || paper.metadata?.summary || paper.journal || "No summary recorded."}</p>
    {paper.metadata?.next_action && !isReference && <p className="nextAction"><span>다음 작업</span>{paper.metadata.next_action}</p>}
    <div className="metaLine"><span>{refs.projectMap.get(paper.project_id)?.title || "No project"}</span>{!isReference && <span>{figures.length} figures</span>}<span>{todos.length} tasks</span><span>{notes.length} notes</span>{isReference
      ? (paper.doi && <a className="doiLink" href={`https://doi.org/${paper.doi.replace(/^https?:\/\/(dx\.)?doi\.org\//i, "")}`} target="_blank" rel="noopener noreferrer" onClick={event => event.stopPropagation()}>DOI {paper.doi}</a>)
      : <span>Deadline {paper.deadline_on || "TBD"}</span>}</div>
    {/* Figure는 내 원고용(README 기준) → 읽을 논문 카드에는 버튼을 숨김. 기존 데이터는 그대로 */}
    {!isReference && <div className="toolbarActions">
      <button className="secondary" onClick={event => {
        event.stopPropagation();
        openEditor("figure", null, { paper_id: paper.id });
      }}>Add Figure</button>
    </div>}
    <div onClick={event => event.stopPropagation()}>{inlineCard("figure", null, paper.id)}</div>
    {figures.length > 0 && <div className="figureList">
      {figures.map(figure => <div key={figure.id} onClick={event => event.stopPropagation()}>{inlineCard("figure", figure.id, paper.id) || <button onClick={event => {
        event.stopPropagation();
        openEditor("figure", figure);
      }}>
        <b>{figure.figure_label || "Figure"}</b>
        <span>{figure.title || figure.metadata?.claim || figure.caption || "Untitled figure"}</span>
      </button>}</div>)}
    </div>}
  </article>;
}

function ExperienceCard({ item, refs, openEditor }) {
  return <article className="timelineEntry clickable" onClick={() => openEditor("experience", item)}>
    <div className="cardTop"><h3>{displayTitle(item, "Untitled experience")}</h3><span className="badge">{item.category || "Experience"}</span></div>
    <p className="pre">{formatExperience(item)}</p>
    <div className="metaLine">
      <span>{refs.projectMap.get(item.project_id)?.title || "No project"}</span>
      <span>{refs.paperMap.get(item.metadata?.related_paper_id)?.title || "No paper"}</span>
      {experienceSkills(item).slice(0, 3).map(skill => <span key={skill}>{skill}</span>)}
    </div>
  </article>;
}

function PortfolioCard({ item, refs, openEditor }) {
  return <article className="card clickable" onClick={() => openEditor("portfolio", item)}>
    <div className="cardTop">
      <div><span className="eyebrow">{item.metadata?.status || item.visibility || "private"}</span><h3>{displayTitle(item, "Untitled portfolio item")}</h3></div>
      <span className="badge">{item.featured ? "Featured" : portfolioCategory(item)}</span>
    </div>
    <p>{item.summary || item.body || "No summary recorded."}</p>
    <div className="metaLine">
      <span>{refs.projectMap.get(item.project_id)?.title || "No project"}</span>
      <span>{refs.paperMap.get(item.paper_id)?.title || "No paper"}</span>
      {(item.metadata?.skills || []).slice(0, 3).map(skill => <span key={skill}>{skill}</span>)}
    </div>
  </article>;
}

// ─────────────────────────────────────────────────────────────
// 인라인 카드 편집기
// 목록 안에서 그대로 열리는 카드. 위에서 아래로 "중요한 순서"로 배치한다.
//   ① 머리줄: 종류 태그 · 새 카드/수정 표시 · 닫기
//   ② 제목 한 줄 (큰 글씨, 테두리 없는 입력칸 — 노션 페이지 제목처럼)
//   ③ 핵심 속성 줄 (라벨 | 값) — 종류마다 꼭 필요한 것만
//   ④ 본문 칸 (긴 글)
//   ⑤ "추가 정보" 접기 — 링크·연결·행정 정보처럼 가끔 쓰는 칸
//   ⑥ 저장/취소 줄 (폰에서는 화면 아래에 붙음)
// 저장 로직·값 이름(values의 key)은 기존과 같다. 배치만 바뀐다.
// ─────────────────────────────────────────────────────────────
function RecordEditor({ editor, refs, saveState, setSaveState, onSave, onDelete, onClose, initialDraft, onDraft }) {
  const [values, setValuesState] = useState(() => initialDraft ?? formInitialValues(editor.type, editor.record, editor.defaults));
  const latestValues = useRef(values);
  function setValues(update) {
    const next = typeof update === "function" ? update(latestValues.current) : update;
    latestValues.current = next;
    onDraft(next);
    setValuesState(next);
  }
  const isEdit = Boolean(editor.record?.id);
  const title = isEdit ? (editor.record.title || recordNames[editor.type]) :
    (editor.type === "paper" && editor.defaults?.paper_kind === "reference" ? "새 참고 문헌" : `새 ${recordNames[editor.type] || "기록"}`);
  // 머리줄 태그: 논문은 구분(내 원고/읽을 논문)까지 보여 준다
  const kindLabel = editor.type === "paper"
    ? ((paperKinds.find(([value]) => value === values.paper_kind) || [, "논문"])[1] || "논문")
    : (recordNames[editor.type] || "기록");
  const cardRef = useRef(null);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    // 카드가 열리면 화면에 보이게 하고 첫 입력칸(제목)에 커서를 둔다
    cardRef.current?.scrollIntoView({ block: "nearest" });
    cardRef.current?.querySelector("input, textarea")?.focus({ preventScroll: true });
  }, []);

  async function submit(event) {
    event.preventDefault();
    if (pending) return;
    if (editor.type === "note" && !noteText(values).trim()) {
      setSaveState({ ok: false, message: "연구 노트 항목 중 하나를 적어 주세요." });
      return;
    }
    setPending(true);
    setSaveState(null);
    try {
      await onSave(editor.type, editor.record, values);
      setSaveState({ ok: true, message: "저장했어요." });
      onClose();
    } catch (error) {
      setSaveState({ ok: false, message: error.message });
      setPending(false);
    }
  }

  // 키보드: Ctrl/⌘ + Enter = 저장 (긴 글을 쓰다가 손을 떼지 않고 저장)
  function onKeyDown(event) {
    if (!event.nativeEvent.isComposing && event.keyCode !== 229 && (event.metaKey || event.ctrlKey) && event.key === "Enter") {
      event.preventDefault();
      event.currentTarget.requestSubmit();
    }
  }

  return <form className={`entryCard card entry-${editor.type}`} aria-label={title} ref={cardRef} onSubmit={submit} onKeyDown={onKeyDown}>
      <div className="entryCardHead">
        <span className={`entryKind ${editor.type === "paper" ? (values.paper_kind || "unsorted") : editor.type}`}>{kindLabel}</span>
        <span className="entryMode">{isEdit ? "수정 중" : "새 카드"}</span>
        <button type="button" className="entryClose" onClick={onClose} disabled={pending} aria-label="닫기" title="닫기">×</button>
      </div>
      {workspaceGuides[editor.type] && <EditorGuide guide={workspaceGuides[editor.type]} defaultOpen={!isEdit && !isNarrowScreen()}/>}
      <EditorFields type={editor.type} values={values} setValues={setValues} refs={refs} legacyNote={editor.type === "note" && Boolean(editor.record?.metadata?.note_sections ? editor.record.metadata.note_free_body : editor.record?.body)}/>
      {saveState && !saveState.ok && <div className="importMessages error" role="alert"><p>{saveState.message}</p></div>}
      <div className="editorActions">
        {isEdit && <button type="button" className="danger" onClick={() => onDelete(editor.type, editor.record)} disabled={pending}>삭제</button>}
        <span className="entryHint" aria-hidden="true">Ctrl/⌘ + Enter 저장</span>
        <button type="button" className="secondary" onClick={onClose} disabled={pending}>취소</button>
        <button type="submit" className="primary" disabled={pending}>{pending ? "저장 중…" : "저장"}</button>
      </div>
    </form>;
}

// 폰처럼 좁은 화면인지 (CSS의 900px 기준과 같음). 카드는 클릭 뒤에만 그려지므로 서버 렌더링과 어긋나지 않음
// → 폰에서는 작성 기준을 접어 두고 제목·핵심 칸이 먼저 보이게 한다
function isNarrowScreen() {
  return typeof window !== "undefined" && window.matchMedia?.("(max-width: 900px)").matches;
}

// ── 카드 안 배치용 작은 부품 ──────────────────────────────────
// 제목: 큰 글씨, 테두리 없음. 필수 여부는 기존과 같게 required로 전달
function TitleInput({ value, onChange, placeholder, required = false, label = "제목" }) {
  return <label className="entryTitle"><span className="entryTitleLabel">{label}</span>
    <input value={value || ""} placeholder={placeholder} required={required} onChange={event => onChange(event.target.value)}/>
  </label>;
}
// 핵심 속성 묶음: 안의 label 하나가 "라벨 | 값" 한 줄이 된다 (CSS .entryProps)
function Props({ children }) { return <div className="entryProps">{children}</div>; }
// 긴 글 묶음: 라벨이 작은 소제목, 아래에 넓은 입력칸 (CSS .entryLong)
function Long({ children, className = "" }) { return <div className={`entryLong ${className}`}>{children}</div>; }
// 가끔 쓰는 칸 접기. 이미 값이 있으면 펼친 채로 시작해서 기존 내용이 숨지 않게 한다
function More({ title = "추가 정보", values, keys, children }) {
  const filled = keys.some(key => {
    const value = values[key];
    return Array.isArray(value) ? value.length > 0 : String(value ?? "").trim() !== "";
  });
  return <details className="entryMore" open={filled || undefined}>
    <summary>{title}{!filled && <small>선택</small>}</summary>
    <div className="entryMoreBody">{children}</div>
  </details>;
}

// 프로젝트 상태: 저장값(active 등)은 그대로, 보이는 글자만 한국어
const projectStatusOptions = [["planning", "계획"], ["active", "진행 중"], ["paused", "보류"], ["completed", "완료"], ["archived", "보관"]];

function EditorFields({ type, values, setValues, refs, legacyNote }) {
  const set = (key, value) => setValues(current => ({ ...current, [key]: value }));
  const relationKeys = ["project_id", ...(["todo", "note", "experience", "portfolio", "paper"].includes(type) ? ["paper_id"] : [])];
  const commonRelations = <>
    <SelectField label="연결할 과제" value={values.project_id || ""} onChange={value => set("project_id", value)} options={[["", "연결 안 함"], ...refs.projects.map(item => [item.id, displayTitle(item, "Project")])]}/>
    {relationKeys.includes("paper_id") && <SelectField label="연결할 논문" value={values.paper_id || ""} onChange={value => set("paper_id", value)} options={[["", "연결 안 함"], ...refs.papers.map(item => [item.id, displayTitle(item, "Paper")])]}/>}
  </>;

  if (type === "todo") return <div className="editorGrid">
    <TitleInput value={values.title} onChange={value => set("title", value)} placeholder="무엇을 할까요?" required/>
    <Props>
      <TextField label="날짜" type="date" value={values.date} onChange={value => set("date", value)}/>
      <div className="todoEditorDates"><button type="button" className="secondary" onClick={() => set("date", relativeTodoDay(0))}>오늘</button><button type="button" className="secondary" onClick={() => set("date", relativeTodoDay(1))}>내일</button></div>
      <SelectField label="우선순위" value={String(values.priority || 3)} onChange={value => set("priority", value)} options={["1", "2", "3", "4", "5"].map(item => [item, item === "1" ? "1 · 가장 높음" : item === "5" ? "5 · 낮음" : item])}/>
      <TextField label="분류" value={values.category} onChange={value => set("category", value)} placeholder="예: Research"/>
      <label className="checkField"><span>완료</span><input type="checkbox" checked={Boolean(values.completed)} onChange={event => set("completed", event.target.checked)}/></label>
    </Props>
    <Long><TextArea label="메모" value={values.description} onChange={value => set("description", value)} placeholder="필요하면 짧게"/></Long>
    <More title="연결" values={values} keys={relationKeys}><Props>{commonRelations}</Props></More>
  </div>;

  if (type === "project") return <div className="editorGrid">
    <TitleInput value={values.title} onChange={value => set("title", value)} placeholder="과제 이름" required/>
    <Props>
      <SelectField label="상태" value={values.status} onChange={value => set("status", value)} options={projectStatusOptions}/>
      <SelectField label="분야" value={values.area} onChange={value => set("area", value)} options={projectAreas.filter(item => item !== "All").map(item => [item, item])}/>
      <TextField label="진행률 (%)" type="number" value={values.progress} onChange={value => set("progress", value)}/>
      <div className="propPair"><TextField label="시작 월" type="month" value={values.start_month} onChange={value => set("start_month", value)}/><TextField label="종료 월" type="month" value={values.end_month} onChange={value => set("end_month", value)}/></div>
      <TextField label="다음 작업" value={values.next_action} onChange={value => set("next_action", value)} placeholder="이번 주에 할 일 하나"/>
    </Props>
    <Long>
      <TextArea label="과제 한 줄 소개" value={values.summary} onChange={value => set("summary", value)}/>
      <TextArea label="최종 목표·산출물" value={values.objectives} onChange={value => set("objectives", value)}/>
    </Long>
    <More title="과제 정보" values={values} keys={["organization", "principal_investigator", "role", "program", "project_content"]}>
      <Props>
        <TextField label="주관 기관" value={values.organization} onChange={value => set("organization", value)}/>
        <TextField label="연구책임자" value={values.principal_investigator} onChange={value => set("principal_investigator", value)}/>
        <TextField label="내 역할" value={values.role} onChange={value => set("role", value)}/>
        <TextField label="사업·지원 기관" value={values.program} onChange={value => set("program", value)}/>
      </Props>
      <Long><TextArea label="연구 내용" value={values.project_content} onChange={value => set("project_content", value)}/></Long>
    </More>
    <More title="연차별 계획" values={values} keys={["yearly_plan"]}>
      <ProjectPlanEditor items={values.yearly_plan} onChange={value => set("yearly_plan", value)}/>
    </More>
  </div>;

  if (type === "paper") {
    const isReference = values.paper_kind === "reference";
    return <div className="editorGrid">
      <TitleInput value={values.title} onChange={value => set("title", value)} placeholder={isReference ? "논문 제목" : "원고 제목 (가제도 괜찮아요)"} required/>
      <Props>
        <SelectField label="논문 구분" value={values.paper_kind} onChange={value => setValues(current => ({
          ...current, paper_kind: value,
          stage: value === "reference" ? (readingStages.includes(current.stage) ? current.stage : readingStages[0]) : (readingStages.includes(current.stage) ? "Idea" : current.stage)
        }))} options={paperKinds}/>
        <SelectField label={isReference ? "읽기 상태" : "진행 단계"} value={values.stage} onChange={value => set("stage", value)} options={(isReference ? readingStages : paperStages).map(item => [item, item])}/>
        {isReference
          ? <TextField label="DOI" value={values.doi} onChange={value => set("doi", value)} placeholder="10.xxxx/…"/>
          : <TextField label="다음 마감" type="date" value={values.deadline_on} onChange={value => set("deadline_on", value)}/>}
        {!isReference && <TextField label="다음 수정·작업" value={values.next_action} onChange={value => set("next_action", value)} placeholder="하나만 적기"/>}
      </Props>
      <Long><TextArea label={isReference ? "핵심 결과 · 비교할 조건 · 인용할 그림" : "연구 질문 · 주요 결과"} value={values.summary} onChange={value => set("summary", value)}/></Long>
      <More values={values} keys={["journal", "role", "skills", ...relationKeys]}>
        <Props>
          <TextField label="저널" value={values.journal} onChange={value => set("journal", value)}/>
          <TextField label="내 역할" value={values.role} onChange={value => set("role", value)}/>
          <TextField label="방법·역량" value={values.skills} onChange={value => set("skills", value)}/>
          {commonRelations}
        </Props>
      </More>
    </div>;
  }

  if (type === "figure") return <div className="editorGrid">
    <TitleInput value={values.title} onChange={value => set("title", value)} placeholder="그림 제목"/>
    <Props>
      <TextField label="그림 번호" value={values.figure_label} onChange={value => set("figure_label", value)} placeholder="예: Fig. 3"/>
      <TextField label="상태" value={values.status} onChange={value => set("status", value)}/>
      <TextField label="다음 작업" value={values.next} onChange={value => set("next", value)}/>
    </Props>
    <Long>
      <TextField label="그림이 뒷받침하는 주장" value={values.claim} onChange={value => set("claim", value)}/>
      <TextArea label="그림 설명" value={values.caption} onChange={value => set("caption", value)}/>
    </Long>
    <More values={values} keys={["data", "reference"]}>
      <Props>
        <SelectField label="논문" value={values.paper_id || ""} onChange={value => set("paper_id", value)} options={refs.papers.map(item => [item.id, displayTitle(item, "Paper")])}/>
        <TextField label="데이터·파일 위치" value={values.data} onChange={value => set("data", value)}/>
        <TextField label="참고 자료" value={values.reference} onChange={value => set("reference", value)}/>
      </Props>
    </More>
  </div>;

  if (type === "memo") return <div className="editorGrid">
    <TitleInput value={values.title} onChange={value => set("title", value)} placeholder="제목 (선택)"/>
    <Long><TextArea label="메모" value={values.body} onChange={value => set("body", value)} required/></Long>
  </div>;

  if (type === "note") return <div className="editorGrid">
    <TitleInput value={values.title} onChange={value => set("title", value)} placeholder="무엇에 대한 노트인가요?"/>
    <Props>
      <SelectField label="노트 종류" value={values.note_type} onChange={value => set("note_type", value)} options={noteTypes.filter(item => item !== "All").map(item => [item, item])}/>
      <TextField label="태그" value={values.tags} onChange={value => set("tags", value)} placeholder="쉼표로 구분"/>
    </Props>
    <Long>
      {noteSections.map(([key, label, hint]) => <TextArea key={key} label={label} placeholder={hint} value={values[key]} onChange={value => set(key, value)}/>)}
      {(legacyNote || values.body) && <TextArea label="기존 메모" value={values.body} onChange={value => set("body", value)}/>}
    </Long>
    <More title="연결" values={values} keys={relationKeys}><Props>{commonRelations}</Props></More>
  </div>;

  if (type === "experience") return <div className="editorGrid">
    <TitleInput value={values.title} onChange={value => set("title", value)} placeholder="어떤 일이었나요? (한 줄)" required/>
    <Props>
      <TextField label="날짜" type="date" value={values.occurred_on} onChange={value => set("occurred_on", value)}/>
      <TextField label="분류" value={values.category} onChange={value => set("category", value)}/>
      <TextField label="역량·키워드" value={values.skills} onChange={value => set("skills", value)} placeholder="쉼표로 구분"/>
    </Props>
    {/* STAR 네 칸: 넓은 화면에서는 2×2, 폰에서는 한 줄씩 */}
    <Long className="starGrid">
      <TextArea label="S · 상황" value={values.situation} onChange={value => set("situation", value)}/>
      <TextArea label="T · 내 과제·역할" value={values.task} onChange={value => set("task", value)}/>
      <TextArea label="A · 내가 한 행동" value={values.action} onChange={value => set("action", value)}/>
      <TextArea label="R · 결과·수치" value={values.result} onChange={value => set("result", value)}/>
    </Long>
    <Long><TextArea label="면접에서 말할 한 문장" value={values.interview_talking_point} onChange={value => set("interview_talking_point", value)}/></Long>
    <More values={values} keys={["lessons_learned", "ai_usage", "evidence", "github_url", "deployment_url", ...relationKeys]}>
      <Long>
        <TextArea label="배운 점" value={values.lessons_learned} onChange={value => set("lessons_learned", value)}/>
        <TextArea label="근거·첨부 자료" value={values.evidence} onChange={value => set("evidence", value)}/>
        <TextArea label="AI 사용 방식" value={values.ai_usage} onChange={value => set("ai_usage", value)}/>
      </Long>
      <Props>
        <TextField label="GitHub 주소" value={values.github_url} onChange={value => set("github_url", value)}/>
        <TextField label="결과물 주소" value={values.deployment_url} onChange={value => set("deployment_url", value)}/>
        {commonRelations}
      </Props>
    </More>
  </div>;

  return <div className="editorGrid">
    <TitleInput value={values.title} onChange={value => set("title", value)} placeholder="보여줄 성과 이름" required/>
    <Props>
      <TextField label="연도" type="number" value={values.year} onChange={value => set("year", value)}/>
      <SelectField label="분류" value={values.category} onChange={value => set("category", value)} options={portfolioCategories.map(item => [item, item])}/>
      <TextField label="상태" value={values.status} onChange={value => set("status", value)}/>
    </Props>
    <Long>
      <TextArea label="대표 성과·내 기여" value={values.summary} onChange={value => set("summary", value)}/>
      <TextArea label="공개 가능한 근거" value={values.evidence} onChange={value => set("evidence", value)}/>
    </Long>
    <More values={values} keys={["skills", "github_url", "deployment_url", ...relationKeys]}>
      <Props>
        <TextField label="방법·역량" value={values.skills} onChange={value => set("skills", value)}/>
        <TextField label="GitHub 주소" value={values.github_url} onChange={value => set("github_url", value)}/>
        <TextField label="결과물 주소" value={values.deployment_url} onChange={value => set("deployment_url", value)}/>
        {commonRelations}
      </Props>
    </More>
  </div>;
}

function ProjectPlanEditor({ items = [], onChange }) {
  const update = (index, key, value) => onChange(items.map((item, itemIndex) => itemIndex === index ? { ...item, [key]: value } : item));
  const remove = index => onChange(items.filter((_, itemIndex) => itemIndex !== index).map((item, itemIndex) => ({ ...item, year_number: itemIndex + 1, label: `${itemIndex + 1}차년도` })));
  const add = () => onChange([...items, createYearlyPlanItem(items.length + 1, crypto.randomUUID())]);

  return <section className="projectPlanEditor wide">
    <div className="projectPlanHead">
      <div><h4>연차별 계획</h4><p>연차별 목표, 수행 내용과 산출물을 기록합니다.</p></div>
      <button type="button" className="secondary" onClick={add}>＋ 연차 추가</button>
    </div>
    {items.length === 0 && <p className="mutedText">아직 연차 계획이 없어요. ＋ 연차 추가를 눌러 1차년도부터 적어 보세요.</p>}
    {items.map((item, index) => <section className="yearPlanEditor" key={item.id || index}>
      <div className="yearPlanTitle">
        <TextField label="연차 이름" value={item.label} onChange={value => update(index, "label", value)}/>
        <button type="button" className="danger" onClick={() => remove(index)}>삭제</button>
      </div>
      <div className="yearPlanFields">
        <TextField label="시작 월" type="month" value={item.start_month} onChange={value => update(index, "start_month", value)}/>
        <TextField label="종료 월" type="month" value={item.end_month} onChange={value => update(index, "end_month", value)}/>
        <SelectField label="상태" value={item.status} onChange={value => update(index, "status", value)} options={projectStatusOptions.filter(([value]) => value !== "archived")}/>
        <TextField label="진행률 (%)" type="number" value={item.progress} onChange={value => update(index, "progress", value)}/>
        <TextArea label="연차 목표" value={item.objective} onChange={value => update(index, "objective", value)}/>
        <TextArea label="수행 내용" value={item.activities} onChange={value => update(index, "activities", value)}/>
        <TextArea label="예상 산출물" value={item.deliverables} onChange={value => update(index, "deliverables", value)}/>
      </div>
    </section>)}
  </section>;
}

function TextField({ label, value, onChange, type = "text", required = false, placeholder }) {
  return <label><span>{label}</span><input type={type} value={value || ""} placeholder={placeholder} onChange={event => onChange(event.target.value)} required={required}/></label>;
}

function TextArea({ label, value, onChange, required = false, placeholder }) {
  return <label className="wide"><span>{label}</span><textarea value={value || ""} placeholder={placeholder} onChange={event => onChange(event.target.value)} required={required}/></label>;
}

function SelectField({ label, value, onChange, options }) {
  return <label><span>{label}</span><select value={value || ""} onChange={event => onChange(event.target.value)}>{options.map(([optionValue, optionLabel]) => <option key={optionValue || "empty"} value={optionValue}>{optionLabel}</option>)}</select></label>;
}

function DataBanner({ state, counts, saveState }) {
  if (!state.configured) return <div className="demoBanner error">Supabase is not configured. Add NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY.</div>;
  if (state.loading) return <div className="demoBanner">Loading authenticated Supabase data...</div>;
  if (!state.signedIn) return <div className="demoBanner">Sign in under Settings to load your private Supabase workspace data.</div>;
  if (state.error) return <div className="demoBanner error">{state.error}</div>;
  if (saveState) return <div className={saveState.ok ? "demoBanner" : "demoBanner error"}>{saveState.message}</div>;
  return <div className="demoBanner">Loaded {counts.total} Supabase rows for the authenticated user.</div>;
}

function DataViewState({ state, isEmpty, emptyTitle, emptyBody, emptyAction = null, children }) {
  if (state.loading) return <StatePanel title="Loading Supabase data" body="Fetching rows for the authenticated user."/>;
  if (!state.configured) return <StatePanel title="Supabase is not configured" body="Set the public Supabase URL and anon key to load workspace data."/>;
  if (!state.signedIn) return <StatePanel title="Sign in required" body="Open Settings and sign in before viewing imported private data."/>;
  if (state.error) return <StatePanel title="Could not load Supabase data" body={state.error} tone="error"/>;
  if (isEmpty) return <StatePanel title={emptyTitle} body={emptyBody} action={emptyAction}/>;
  return children;
}

function GlobalSearch({ query, setQuery, results, setTab, openEditor }) {
  return <section className="panel globalSearch">
    <input value={query} onChange={event => setQuery(event.target.value)} placeholder="Search todos, projects, papers, notes, experiences and portfolio"/>
    {query.trim() && <div className="searchResults">
      {results.length === 0 && <p className="mutedText">No matching records.</p>}
      {results.slice(0, 12).map(result => <button key={`${result.type}-${result.record.id}`} onClick={() => {
        setTab(result.tab);
        if (result.type !== "memo") openEditor(result.type, result.record);
      }}>
        <span>{result.label}</span>
        <b>{result.title}</b>
        <small>{result.detail}</small>
      </button>)}
    </div>}
  </section>;
}

function StatePanel({ title, body, tone = "neutral", action = null }) {
  return <section className={`panel statePanel ${tone}`}><h3>{title}</h3><p>{body}</p>{action}</section>;
}

function ActionPanel({ title, items, empty, render }) {
  return <section className="panel section actionPanel"><SectionTitle title={title} sub={`${items.length} items`}/><InlineEmpty items={items} message={empty}/>{items.map(render)}</section>;
}

function TimelineArchive({ grouped, renderItem }) {
  if (grouped.length === 0) return <StatePanel title="No timeline entries" body="Change filters or add a new experience."/>;
  return <div className="archive">
    {grouped.map(([year, months]) => <section className="panel section archiveYear" key={year}>
      <h3>{year}</h3>
      {months.map(([month, dates]) => <div className="archiveMonth" key={month}>
        <h4>{monthNames[Number(month)]}</h4>
        {dates.map(([date, items]) => <div className="archiveDay" key={date}>
          <div className="archiveDate"><b>{date}</b><span>{formatWeekday(date)}</span></div>
          <div className="archiveItems">{items.map(renderItem)}</div>
        </div>)}
      </div>)}
    </section>)}
  </div>;
}

// 카드 맨 위의 "한 건의 기준" 안내 (lib/workspace-guides.js).
// guide = [한 건의 단위, 무엇을 적을지, "예: …"]
// 한 줄 요약(단위)만 보이고, 눌러 펼치면 설명·예시가 나온다.
// 새 카드에서는 펼친 채로, 기존 카드를 고칠 때는 접힌 채로 시작 → 수정할 때 방해되지 않게.
function EditorGuide({ guide, defaultOpen = false }) {
  const [unit, body, example] = guide;
  const exampleText = (example || "").replace(/^예\s*:\s*/, "");
  return <details className="editorGuide" open={defaultOpen || undefined}>
    <summary><span className="editorGuideLabel">한 건 =</span><b>{unit}</b></summary>
    <p>{body}</p>
    {exampleText && <p className="editorGuideExample"><span>예시</span>{exampleText}</p>}
  </details>;
}

function InlineEmpty({ items, message }) {
  if (items.length > 0) return null;
  return <p className="mutedText">{message}</p>;
}

function KPI({ label, value }) {
  return <div className="panel kpi"><span>{label}</span><b>{value}</b></div>;
}

function SectionTitle({ title, sub }) {
  return <div className="sectionTitle"><div><h3>{title}</h3><p>{sub}</p></div></div>;
}

function PreviewStat({ label, value }) {
  return <div><span>{label}</span><b>{value}</b></div>;
}

function Segmented({ options, value, onChange }) {
  return <div className="segmented">{options.map(option => <button key={option} className={value === option ? "active" : ""} onClick={() => onChange(option)}>{option}</button>)}</div>;
}

function TaskLine({ item, onClick }) {
  return <button className={isDone(item) ? "taskLine done" : "taskLine"} onClick={onClick}><b>{displayTitle(item, "Untitled todo")}</b><span>{todoDate(item) || "No date"} | {todoCategory(item)} | P{item.priority || 3}</span></button>;
}

function CompactRecord({ title, meta, onClick }) {
  return <button className="compactRecord" onClick={onClick}><b>{title}</b><span>{meta}</span></button>;
}

function ProgressRow({ label, value, status, onClick }) {
  return <button className="progressRow" onClick={onClick}><div><b>{label}</b><span>{status}</span></div><strong>{value}%</strong><div className="progress"><i style={{ width: `${value}%` }}/></div></button>;
}

function AIBox({ title, desc, action }) {
  return <article className="panel aiBox"><span className="eyebrow">AI WORKFLOW</span><h3>{title}</h3><p>{desc}</p><button className="secondary">{action}</button></article>;
}

async function fetchWorkspaceData(userId) {
  const loaded = await Promise.all([
    fetchTodos(userId),
    ...tableLoads.map(([key, table, select, orders]) => fetchRows({ key, table, select, orders, userId }))
  ]);

  const mismatch = loaded.find(result => result.count !== null && result.count !== result.rows.length);
  if (mismatch) throw new Error(`${mismatch.table}: loaded ${mismatch.rows.length} rows but Supabase reported ${mismatch.count}.`);
  return loaded.reduce((workspace, result) => ({ ...workspace, [result.key]: result.rows }), emptyWorkspace);
}

async function fetchTodos(userId) {
  try {
    return await fetchRows({
      key: "todos",
      table: TABLES.todos,
      select: DEFAULT_SELECTS.todos,
      orders: [["due_on", { ascending: true, nullsFirst: false }], ["created_at", { ascending: false }]],
      userId
    });
  } catch (error) {
    if (!/todo_date/i.test(error.message)) throw error;
    return fetchRows({
      key: "todos",
      table: TABLES.todos,
      select: DEFAULT_SELECTS.todos.replace(/,?\s*todo_date/g, ""),
      orders: [["due_on", { ascending: true, nullsFirst: false }], ["created_at", { ascending: false }]],
      userId
    });
  }
}

async function fetchRows({ key, table, select, orders, userId }) {
  const pageSize = 1000;
  const rows = [];
  let expectedCount = null;

  for (let from = 0; ; from += pageSize) {
    let query = supabase.from(table).select(select, { count: "exact" }).eq("user_id", userId).range(from, from + pageSize - 1);
    for (const [column, options] of orders) query = query.order(column, options);
    const { data, error, count } = await query;
    if (error) throw new Error(`${table}: ${error.message}`);
    if (expectedCount === null) expectedCount = count;
    rows.push(...(data || []));
    if ((data || []).length < pageSize || (expectedCount !== null && rows.length >= expectedCount)) break;
  }

  return { key, table, rows, count: expectedCount };
}

function buildSavePayload(type, record, values, userId) {
  const now = new Date().toISOString();
  const baseMetadata = { ...(record?.metadata || {}) };
  const source = record?.source_key ? {} : { source_file: "ui", source_key: `ui:${type}:${crypto.randomUUID()}`, raw_data: { created_from: "ui", created_at: now } };

  if (type === "todo") {
    const completed = Boolean(values.completed);
    return payload(TABLES.todos, {
      ...source,
      user_id: userId,
      title: values.title || "Untitled todo",
      description: emptyToNull(values.description),
      due_on: emptyToNull(values.date),
      todo_date: values.date || record?.todo_date || "1970-01-01",
      status: completed ? "done" : "open",
      completed_at: completed ? (record?.completed_at || now) : null,
      priority: clampPriority(values.priority),
      project_id: emptyToNull(values.project_id),
      paper_id: emptyToNull(values.paper_id),
      metadata: mergeMetadata(baseMetadata, { category: values.category })
    });
  }

  if (type === "project") {
    return payload(TABLES.projects, {
      ...source,
      user_id: userId,
      title: values.title || "Untitled project",
      status: values.status || "planning",
      progress: progressValue(values.progress),
      started_on: monthToStartDate(values.start_month),
      target_on: monthToEndDate(values.end_month),
      next_action: emptyToNull(values.next_action),
      summary: emptyToNull(values.summary),
      metadata: mergeMetadata(baseMetadata, {
        workspace_active: true,
        area: values.area,
        organization: values.organization,
        principal_investigator: values.principal_investigator,
        role: values.role,
        program: values.program,
        objectives: values.objectives,
        project_content: values.project_content,
        yearly_plan: normalizeYearlyPlan(values.yearly_plan)
      })
    });
  }

  if (type === "paper") {
    return payload(TABLES.papers, {
      ...source,
      user_id: userId,
      project_id: emptyToNull(values.project_id),
      title: values.title || "Untitled paper",
      journal: emptyToNull(values.journal),
      abstract: emptyToNull(values.summary),
      deadline_on: emptyToNull(values.deadline_on),
      doi: emptyToNull(values.doi),
      status: values.paper_kind === "reference" ? (["to_read", "reading", "reviewed"][readingStages.indexOf(values.stage)] || "to_read") : (record && paperKind(record) === values.paper_kind && paperStage(record) === values.stage ? record.status : dbPaperStatus(values.stage)),
      metadata: mergeMetadata(baseMetadata, { workspace_active: true, workflow_stage: values.stage, paper_kind: values.paper_kind, next_action: values.next_action, role: values.role, skills: splitList(values.skills) })
    });
  }

  if (type === "figure") {
    return payload(TABLES.paperFigures, {
      ...source,
      user_id: userId,
      paper_id: emptyToNull(values.paper_id),
      project_id: refsProjectForPaper(values.paper_id),
      figure_label: emptyToNull(values.figure_label),
      title: values.title || values.claim || values.figure_label || "Untitled figure",
      caption: emptyToNull(values.caption),
      status: values.status || "draft",
      metadata: mergeMetadata(baseMetadata, { workspace_active: true, claim: values.claim, data: values.data, next: values.next, reference: values.reference })
    });
  }

  if (type === "memo") {
    return payload(TABLES.notes, {
      ...source,
      user_id: userId,
      title: emptyToNull(values.title),
      body: values.body || "",
      note_type: "idea",
      tags: [],
      is_pinned: false,
      visibility: "private",
      metadata: mergeMetadata(baseMetadata, { workspace_active: true, quick_memo: true })
    });
  }

  if (type === "note") {
    return payload(TABLES.notes, {
      ...source,
      user_id: userId,
      project_id: emptyToNull(values.project_id),
      paper_id: emptyToNull(values.paper_id),
      title: emptyToNull(values.title),
      body: noteText(values),
      note_type: dbNoteType(values.note_type),
      tags: splitList(values.tags),
      metadata: mergeMetadata(baseMetadata, { workspace_active: true, display_type: values.note_type, note_free_body: values.body || "", note_sections: Object.fromEntries(noteSections.map(([key]) => [key, values[key] || ""])) })
    });
  }

  if (type === "experience") {
    return payload(TABLES.experiences, {
      ...source,
      user_id: userId,
      project_id: emptyToNull(values.project_id),
      title: values.title || "Untitled experience",
      category: emptyToNull(values.category),
      situation: emptyToNull(values.situation),
      task: emptyToNull(values.task),
      action: emptyToNull(values.action),
      result: emptyToNull(values.result),
      reflection: emptyToNull(values.lessons_learned),
      tags: splitList(values.skills),
      occurred_on: emptyToNull(values.occurred_on),
      metadata: mergeMetadata(baseMetadata, {
        workspace_active: true,
        related_paper_id: values.paper_id,
        lessons_learned: values.lessons_learned,
        ai_usage: values.ai_usage,
        skills: splitList(values.skills),
        github_url: values.github_url,
        deployment_url: values.deployment_url,
        evidence: values.evidence,
        interview_talking_point: values.interview_talking_point
      })
    });
  }

  return payload(TABLES.portfolioItems, {
    ...source,
    user_id: userId,
    project_id: emptyToNull(values.project_id),
    paper_id: emptyToNull(values.paper_id),
    title: values.title || "Untitled portfolio item",
    summary: emptyToNull(values.summary),
    item_type: dbPortfolioType(values.category),
    external_url: emptyToNull(values.deployment_url || values.github_url),
    published_at: values.year ? `${values.year}-01-01T00:00:00.000Z` : null,
    metadata: mergeMetadata(baseMetadata, {
      workspace_active: true,
      year: values.year,
      category: values.category,
      status: values.status,
      evidence: values.evidence,
      github_url: values.github_url,
      deployment_url: values.deployment_url,
      skills: splitList(values.skills)
    })
  });
}

function payload(table, row) {
  return { table, row: removeUndefinedValues(row) };
}

function formInitialValues(type, record, defaults = {}) {
  const meta = record?.metadata || {};
  if (type === "todo") return {
    title: record?.title || defaults.title || "",
    date: record ? todoDate(record) || "" : defaults.due_on || todayIso(),
    category: todoCategory(record || defaults),
    priority: record?.priority || defaults.priority || 3,
    completed: record ? isDone(record) : false,
    project_id: record?.project_id || defaults.project_id || "",
    paper_id: record?.paper_id || defaults.paper_id || "",
    description: record?.description || ""
  };
  if (type === "project") return {
    title: record?.title || "",
    status: record?.status || "planning",
    area: meta.area || "Research",
    progress: record?.progress || 0,
    start_month: dateToMonth(record?.started_on),
    end_month: dateToMonth(record?.target_on),
    organization: meta.organization || "",
    principal_investigator: meta.principal_investigator || "",
    role: meta.role || "",
    program: meta.program || "",
    next_action: record?.next_action || "",
    summary: record?.summary || "",
    objectives: meta.objectives || "",
    project_content: meta.project_content || "",
    yearly_plan: normalizeYearlyPlan(meta.yearly_plan)
  };
  if (type === "paper") return { title: record?.title || "", paper_kind: record ? paperKind(record) : (defaults.paper_kind || ""), next_action: meta.next_action || "", doi: record?.doi || "", stage: record ? paperStage(record) : (defaults.paper_kind === "reference" ? readingStages[0] : "Idea"), deadline_on: record?.deadline_on || "", journal: record?.journal || "", role: meta.role || "", skills: listText(meta.skills), project_id: record?.project_id || "", paper_id: record?.id || "", summary: record?.abstract || meta.summary || "" };
  if (type === "figure") return { paper_id: record?.paper_id || defaults.paper_id || "", figure_label: record?.figure_label || "", title: record?.title || "", status: record?.status || "draft", claim: meta.claim || "", data: stringifyMeta(meta.data), next: meta.next || "", reference: meta.reference || "", caption: record?.caption || "" };
  if (type === "memo") return { title: record?.title || "", body: record?.body || "" };
  if (type === "note") return { title: record?.title || "", note_type: normalizedNoteType(record || {}), tags: listText(record?.tags), project_id: record?.project_id || "", paper_id: record?.paper_id || "", body: meta.note_sections ? (meta.note_free_body || "") : (record?.body || ""), ...Object.fromEntries(noteSections.map(([key]) => [key, meta.note_sections?.[key] || ""])) };
  if (type === "experience") return {
    title: record?.title || "",
    occurred_on: record?.occurred_on || defaults.occurred_on || todayIso(),
    category: record?.category || "",
    skills: listText(meta.skills || record?.tags),
    project_id: record?.project_id || "",
    paper_id: meta.related_paper_id || "",
    github_url: meta.github_url || "",
    deployment_url: meta.deployment_url || "",
    situation: record?.situation || "",
    task: record?.task || "",
    action: record?.action || "",
    result: record?.result || "",
    lessons_learned: meta.lessons_learned || record?.reflection || "",
    ai_usage: meta.ai_usage || "",
    evidence: meta.evidence || "",
    interview_talking_point: meta.interview_talking_point || ""
  };
  return {
    title: record?.title || "",
    year: portfolioYear(record || defaults),
    category: portfolioCategory(record || defaults),
    status: meta.status || record?.visibility || "",
    summary: record?.summary || "",
    evidence: meta.evidence || "",
    github_url: meta.github_url || "",
    deployment_url: meta.deployment_url || record?.external_url || "",
    skills: listText(meta.skills),
    project_id: record?.project_id || "",
    paper_id: record?.paper_id || ""
  };
}

function tableForEditorType(type) {
  return {
    todo: { table: TABLES.todos },
    project: { table: TABLES.projects },
    paper: { table: TABLES.papers },
    figure: { table: TABLES.paperFigures },
    memo: { table: TABLES.notes },
    note: { table: TABLES.notes },
    experience: { table: TABLES.experiences },
    portfolio: { table: TABLES.portfolioItems }
  }[type];
}

function buildReferences(data) {
  return {
    projects: data.projects,
    papers: data.papers,
    projectMap: new Map(data.projects.map(item => [item.id, item])),
    paperMap: new Map(data.papers.map(item => [item.id, item])),
    figuresByPaper: groupBy(data.paperFigures, "paper_id")
  };
}

function toActiveWorkspace(data) {
  return {
    todos: data.todos,
    projects: data.projects.filter(isActiveWorkspaceRecord),
    papers: data.papers.filter(isActiveWorkspaceRecord),
    paperFigures: data.paperFigures.filter(isActiveWorkspaceRecord),
      notes: data.notes.filter(record => isActiveWorkspaceRecord(record) && record.metadata?.kind !== "learning_map"),
    experiences: data.experiences.filter(isActiveWorkspaceRecord),
    portfolioItems: data.portfolioItems.filter(isActiveWorkspaceRecord)
  };
}

function isActiveWorkspaceRecord(record) {
  return record?.source_file === "ui" || record?.metadata?.workspace_active === true;
}

function buildCounts(data) {
  return {
    todos: data.todos.length,
    projects: data.projects.length,
    papers: data.papers.length,
    paperFigures: data.paperFigures.length,
    notes: data.notes.length,
    experiences: data.experiences.length,
    portfolioItems: data.portfolioItems.length,
    total: data.todos.length + data.projects.length + data.papers.length + data.paperFigures.length + data.notes.length + data.experiences.length + data.portfolioItems.length
  };
}

function buildLegacyCounts(allData, activeData) {
  return {
    projects: allData.projects.length - activeData.projects.length,
    papers: allData.papers.length - activeData.papers.length,
    paperFigures: allData.paperFigures.length - activeData.paperFigures.length,
    notes: allData.notes.length - activeData.notes.length,
    experiences: allData.experiences.length - activeData.experiences.length,
    portfolioItems: allData.portfolioItems.length - activeData.portfolioItems.length,
    total: (allData.projects.length - activeData.projects.length) +
      (allData.papers.length - activeData.papers.length) +
      (allData.paperFigures.length - activeData.paperFigures.length) +
      (allData.notes.length - activeData.notes.length) +
      (allData.experiences.length - activeData.experiences.length) +
      (allData.portfolioItems.length - activeData.portfolioItems.length)
  };
}

function searchWorkspace(data, query) {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  return [
    ...data.todos.map(record => searchResult("todo", "Todos", "todos", record, [record.title, record.description, todoCategory(record)])),
    ...data.projects.map(record => searchResult("project", "Projects", "projects", record, [record.title, record.summary, record.next_action, projectArea(record)])),
    ...data.papers.map(record => searchResult("paper", "Papers", "papers", record, [record.title, record.abstract, record.journal, paperStage(record)])),
    ...data.notes.map(record => isQuickMemo(record)
      ? searchResult("memo", "Quick Memos", "memos", record, [record.title, record.body])
      : searchResult("note", "Research Notes", "notes", record, [record.title, record.body, record.note_type])),
    ...data.experiences.map(record => searchResult("experience", "Experiences", "star", record, [record.title, record.category, record.situation, record.action, record.result])),
    ...data.portfolioItems.map(record => searchResult("portfolio", "Portfolio", "portfolio", record, [record.title, record.summary, portfolioCategory(record)]))
  ].filter(result => result.haystack.includes(q));
}

function searchResult(type, label, tab, record, values) {
  return { type, label, tab, record, title: displayTitle(record, "Untitled"), detail: values.filter(Boolean).slice(1, 3).join(" | "), haystack: values.filter(Boolean).join(" ").toLowerCase() };
}

function groupTimeline(items, getDate) {
  const years = groupByValue(items, item => new Date(`${getDate(item)}T00:00:00`).getFullYear(), "desc");
  return years.map(([year, yearItems]) => [year, groupByValue(yearItems, item => new Date(`${getDate(item)}T00:00:00`).getMonth()).map(([month, monthItems]) => [month, groupByValue(monthItems, getDate, "desc")])]);
}

function groupByValue(items, getValue, direction = "asc") {
  const map = new Map();
  for (const item of items) {
    const value = getValue(item) || "Unsorted";
    if (!map.has(value)) map.set(value, []);
    map.get(value).push(item);
  }
  return Array.from(map.entries()).sort(([a], [b]) => direction === "desc" ? String(b).localeCompare(String(a)) : String(a).localeCompare(String(b)));
}

function groupByStage(items, getStage, stages) {
  const map = new Map(stages.map(stage => [stage, []]));
  for (const item of items) {
    const stage = getStage(item);
    if (!map.has(stage)) map.set(stage, []);
    map.get(stage).push(item);
  }
  return Array.from(map.entries());
}

function groupBy(items, key) {
  const grouped = new Map();
  for (const item of items) {
    const value = item[key];
    if (!value) continue;
    if (!grouped.has(value)) grouped.set(value, []);
    grouped.get(value).push(item);
  }
  return grouped;
}

function textMatches(item, query, fields) {
  if (!query.trim()) return true;
  const q = query.trim().toLowerCase();
  return fields.map(field => item[field]).filter(Boolean).join(" ").toLowerCase().includes(q);
}

function displayTitle(item, fallback) {
  return item?.title || item?.name || item?.raw_data?.title || item?.raw_data?.name || fallback;
}

function progressValue(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return 0;
  return Math.max(0, Math.min(100, Math.round(number)));
}

function isDone(item) {
  return item?.status === "done" || Boolean(item?.completed_at);
}

function todoDate(item) {
  return item?.due_on || item?.todo_date || null;
}

function todoCategory(item) {
  return item?.metadata?.category || item?.raw_data?.category || item?.category || "General";
}

function todoPriorityLabel(item) {
  return item?.metadata?.original_priority || `P${item?.priority || 3}`;
}

function projectArea(project) {
  return project?.metadata?.area || project?.raw_data?.area || "Research";
}

function projectYearlyPlan(project) {
  return normalizeYearlyPlan(project?.metadata?.yearly_plan);
}

function formatProjectPeriod(project) {
  return formatMonthRange(dateToMonth(project?.started_on), dateToMonth(project?.target_on));
}

function formatMonthRange(startMonth, endMonth) {
  if (startMonth && endMonth) return `${startMonth} - ${endMonth}`;
  if (startMonth) return `${startMonth} - ongoing`;
  if (endMonth) return `Until ${endMonth}`;
  return "Period not set";
}

function paperKind(paper) {
  const value = paper?.metadata?.paper_kind;
  return value === "manuscript" || value === "reference" ? value : "";
}

function paperStage(paper) {
  const metaStage = paper?.metadata?.workflow_stage;
  if (paperKind(paper) === "reference") {
    return readingStages.includes(metaStage) ? metaStage : ({ to_read: readingStages[0], reading: readingStages[1], reviewed: readingStages[2] }[paper.status] || readingStages[0]);
  }
  if (paperStages.includes(metaStage)) return metaStage;
  return {
    to_read: "Idea",
    reading: "Idea",
    reviewed: "In Progress",
    analysis: "In Progress",
    drafting: "Writing",
    manuscript: "Writing",
    submitted: "Submitted",
    published: "Published",
    archived: "Archived"
  }[paper?.status] || "In Progress";
}

function normalizedNoteType(note) {
  const display = note?.metadata?.display_type;
  if (display) return display;
  return {
    meeting: "meeting",
    research: "research",
    paper: "paper",
    figure: "experiment",
    career: "miscellaneous",
    idea: "idea",
    portfolio: "miscellaneous"
  }[note?.note_type] || "research";
}

function isQuickMemo(note) {
  return note?.metadata?.quick_memo === true;
}

function memoSignature(memo) {
  return JSON.stringify([memo?.title || "", memo?.body || ""]);
}

function experienceDate(item) {
  return item?.occurred_on || dateKey(item?.created_at) || "1970-01-01";
}

function experienceSkills(item) {
  return unique([...(item?.metadata?.skills || []), ...(item?.tags || [])].filter(Boolean));
}

function portfolioYear(item) {
  const year = item?.metadata?.year || item?.raw_data?.year || (item?.published_at ? new Date(item.published_at).getFullYear() : null);
  return year ? String(year) : "Unsorted";
}

function portfolioDateOrYear(item) {
  const year = portfolioYear(item);
  return year === "Unsorted" ? null : `${year}-01-01`;
}

function portfolioCategory(item) {
  return item?.metadata?.category || {
    project: "Research Project",
    paper: "Publication",
    figure: "Research Project",
    experience: "Other",
    note: "Other",
    link: "Other",
    case_study: "Research Project"
  }[item?.item_type] || "Other";
}

function formatExperience(item) {
  const lines = [["S", item.situation], ["T", item.task], ["A", item.action], ["R", item.result], ["Lessons", item.metadata?.lessons_learned || item.reflection], ["AI", item.metadata?.ai_usage]].filter(([, value]) => value);
  if (lines.length === 0) return item.summary || item.raw_data?.body || "No STAR details recorded.";
  return lines.map(([label, value]) => `${label}: ${value}`).join("\n");
}

function recentActivity(items) {
  return items.filter(Boolean).sort((a, b) => String(b.updated_at || b.created_at).localeCompare(String(a.updated_at || a.created_at)));
}

function availableYears(values) {
  const current = new Date().getFullYear();
  const years = unique(values.map(value => {
    if (!value) return null;
    const date = String(value).length === 4 ? new Date(`${value}-01-01T00:00:00`) : new Date(`${value}T00:00:00`);
    return Number.isNaN(date.getTime()) ? null : date.getFullYear();
  }).filter(Boolean));
  return unique([current, ...years]).sort((a, b) => b - a);
}

function formatDay(date) {
  const parsed = new Date(`${date}T00:00:00`);
  return `${monthNames[parsed.getMonth()]} ${parsed.getDate()}, ${parsed.getFullYear()}`;
}

function formatWeekday(date) {
  const parsed = new Date(`${date}T00:00:00`);
  return weekdays[parsed.getDay()];
}

function todayIso() {
  return localDay();
}

function addDays(date, days) {
  const parsed = new Date(`${date}T00:00:00`);
  parsed.setDate(parsed.getDate() + days);
  return localDay(parsed);
}

function addMonths(date, months) {
  const next = new Date(date);
  next.setMonth(next.getMonth() + months);
  return next;
}

function dateKey(value) {
  if (!value) return null;
  return String(value).slice(0, 10);
}

function buildCalendarMonth(date) {
  const year = date.getFullYear();
  const month = date.getMonth();
  const first = new Date(year, month, 1);
  const days = new Date(year, month + 1, 0).getDate();
  const lead = first.getDay();
  return {
    yearMonth: `${year}-${String(month + 1).padStart(2, "0")}`,
    cells: [...Array(lead).fill(null), ...Array.from({ length: days }, (_, index) => index + 1)]
  };
}

function dbPaperStatus(stage) {
  return {
    Idea: "reading",
    "In Progress": "analysis",
    Writing: "drafting",
    Submitted: "submitted",
    Revision: "submitted",
    Accepted: "submitted",
    Published: "published",
    Archived: "archived"
  }[stage] || "analysis";
}

function dbNoteType(type) {
  return {
    meeting: "meeting",
    research: "research",
    paper: "paper",
    idea: "idea",
    experiment: "figure",
    feedback: "research",
    miscellaneous: "research"
  }[type] || "research";
}

function dbPortfolioType(category) {
  return {
    "Research Project": "project",
    Publication: "paper",
    Award: "case_study",
    "Presentation / Seminar": "case_study",
    "Education / Training": "case_study",
    Certification: "case_study",
    "Development Project": "project",
    Other: "case_study"
  }[category] || "case_study";
}

function mergeMetadata(base, next) {
  return Object.fromEntries(Object.entries({ ...base, ...next }).filter(([, value]) => value !== undefined && value !== ""));
}

function splitList(value) {
  if (Array.isArray(value)) return value.filter(Boolean);
  return String(value || "").split(",").map(item => item.trim()).filter(Boolean);
}

function listText(value) {
  return Array.isArray(value) ? value.join(", ") : value || "";
}

function stringifyMeta(value) {
  if (value == null) return "";
  return typeof value === "string" ? value : JSON.stringify(value);
}

function clampPriority(value) {
  return Math.max(1, Math.min(5, Number(value) || 3));
}

function emptyToNull(value) {
  return value === "" || value === undefined ? null : value;
}

function removeUndefinedValues(row) {
  return Object.fromEntries(Object.entries(row).filter(([, value]) => value !== undefined));
}

function unique(values) {
  return Array.from(new Set(values));
}

function refsProjectForPaper() {
  return undefined;
}
