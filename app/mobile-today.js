"use client";

import { useEffect, useRef, useState } from "react";
import { localDay, mobileTodos, notionLink } from "../lib/mobile-todos";
import { relativeTodoDay, canMoveTodo } from "../lib/todo-schedule";

const notionKey = "research-workspace:mobile-notion-link";
const done = item => item.status === "done" || Boolean(item.completed_at);

export default function MobileToday({ items, state, userId, onAdd, onToggle, onMove, signInPanel, onOpenPlanner }) {
  const [day, setDay] = useState("");
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState("");
  const [notice, setNotice] = useState(null);
  const [link, setLink] = useState("");
  const [linkInput, setLinkInput] = useState("");
  const [linkError, setLinkError] = useState("");
  const lock = useRef(false);

  useEffect(() => {
    const refreshDay = () => setDay(localDay());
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

  useEffect(() => {
    const key = userId ? `${notionKey}:${userId}` : "";
    let saved = "";
    try { saved = key ? notionLink(localStorage.getItem(key) || "") : ""; } catch {}
    setLink(saved);
    setLinkInput(saved);
    setLinkError("");
  }, [userId]);

  const rows = mobileTodos(items, day);
  const completed = rows.filter(done).length;
  const ready = state.signedIn && !state.loading && !state.error && day;
  async function submit(kind, fn) {
    if (!ready || lock.current) return;
    lock.current = true;
    setBusy(kind);
    setNotice(null);
    try {
      await fn();
      setNotice({ text: kind === "add" ? "할 일을 추가했어요." : kind === "move" ? "내일로 옮겼어요." : "변경을 저장했어요." });
    } catch {
      setNotice({ error: true, text: "저장하지 못했어요. 연결을 확인한 뒤 다시 시도해 주세요." });
    } finally {
      lock.current = false;
      setBusy("");
    }
  }

  function add(event) {
    event.preventDefault();
    const value = title.trim();
    if (!value) return;
    submit("add", async () => { await onAdd(value, localDay()); setTitle(""); });
  }

  function saveLink(event) {
    event.preventDefault();
    const next = notionLink(linkInput);
    if (!next && linkInput.trim()) {
      setLinkError("https://로 시작하는 Notion 페이지 주소를 입력해 주세요.");
      return;
    }
    try {
      const key = `${notionKey}:${userId}`;
      if (next) localStorage.setItem(key, next);
      else localStorage.removeItem(key);
      setLink(next);
      setLinkError("");
    } catch {
      setLinkError("이 기기에 링크를 저장하지 못했어요.");
    }
  }

  // 화면에 보일 한국어 날짜: "2026-12-17" → "12월 17일 목요일" (저장·필터에는 계속 day 문자열 사용)
  const dayLabel = formatDayLabel(day);
  // 완료율(0~100): 진행 막대 길이에만 쓰고 계산 로직은 건드리지 않음
  const percent = rows.length ? Math.round((completed / rows.length) * 100) : 0;

  return <div className="phoneHome">
    <section className="panel phoneCard" aria-labelledby="phone-today">
      {/* 1) 머리: 날짜 · 제목 · 완료 개수 */}
      <div className="phoneHeading">
        <div><span className="eyebrow">{dayLabel}</span><h2 id="phone-today">오늘 할 일</h2></div>
        {ready && <span className="phoneCount" aria-label={`${rows.length}개 중 ${completed}개 완료`}><b>{completed}</b>/{rows.length} 완료</span>}
      </div>
      {/* 2) 완료율 막대 — 스크린리더용으로 progressbar 역할을 붙임 */}
      {ready && rows.length > 0 && <div className={percent === 100 ? "phoneProgress complete" : "phoneProgress"}
        role="progressbar" aria-label="오늘 할 일 완료율" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
        <i style={{ width: `${percent}%` }}/>
      </div>}
      {/* 3) 상태별 화면 (로딩 → 설정 없음 → 로그인 필요 → 오류 → 목록) — 순서와 문구는 기존 그대로 */}
      {state.loading ? <p role="status">할 일을 불러오는 중이에요.</p>
        : !state.configured ? <p>워크스페이스 연결 설정이 필요해요.</p>
        : !state.signedIn ? <p>로그인하면 기존 할 일을 사용할 수 있어요.</p>
        : state.error ? <p role="alert">할 일을 불러오지 못했어요. 위의 Refresh로 다시 시도해 주세요.</p>
        : <>
          {rows.length === 0 && <p className="phoneEmpty"><b>오늘 등록된 할 일이 없어요.</b>아래 입력창에서 바로 추가해 보세요.</p>}
          <ul className="phoneTasks">
            {/* 줄 전체가 label이라 어디를 눌러도 체크됨. 저장 중인 줄은 saving 클래스로 흐리게 */}
            {rows.map(item => <li key={item.id} className={busy === item.id ? "saving" : undefined}><label>
              <input type="checkbox" checked={done(item)} disabled={Boolean(busy)}
                onChange={event => { const checked = event.target.checked; submit(item.id, () => onToggle(item, checked)); }} />
              <span>{item.title || "제목 없는 할 일"}</span>
            </label>{canMoveTodo(item) && <button type="button" className="phoneTomorrow" disabled={Boolean(busy)} aria-label={`${item.title || "할 일"} 내일로 이동`} onClick={() => submit("move", async () => {
              const moved = await onMove([item.id], relativeTodoDay(1));
              if (!moved.length) throw new Error("이동할 수 없어요.");
            })}>내일로 →</button>}</li>)}
          </ul>
          {/* 4) 추가 입력줄: 목록 아래에 두고 CSS(.phoneAdd)로 화면 하단에 달라붙게 함 */}
          <form className="phoneInputRow phoneAdd" onSubmit={add}>
            <input aria-label="새 할 일" placeholder="할 일 추가…" value={title} maxLength={240} enterKeyHint="done"
              onChange={event => setTitle(event.target.value)} disabled={Boolean(busy)} />
            <button className="primary" type="submit" disabled={!title.trim() || Boolean(busy)}>{busy === "add" ? "저장 중" : "추가"}</button>
          </form>
        </>}
      {notice && <p role={notice.error ? "alert" : "status"}>{notice.text}</p>}
    </section>
    {state.configured && !state.loading && !state.signedIn && signInPanel}
    {state.signedIn && <section className="panel phoneCard" aria-labelledby="phone-papers">
      <h2 id="phone-papers">논문 바로가기</h2>
      {link && <a className="primary phoneLink" href={link} target="_blank" rel="noopener noreferrer">Notion 논문 페이지 열기 <span aria-hidden="true">↗</span></a>}
      <details open={!link || undefined}>
        <summary>{link ? "Notion 링크 변경" : "Notion 논문 페이지 연결"}</summary>
        <form className="phoneInputRow" onSubmit={saveLink}>
          <input aria-label="Notion 논문 페이지 주소" inputMode="url"
            placeholder="Notion 페이지 링크 붙여넣기" value={linkInput} onChange={event => setLinkInput(event.target.value)} />
          <button className="secondary" type="submit">저장</button>
        </form>
        <p>이 기기에 바로가기만 저장해요. Notion 데이터는 변경하지 않아요.</p>
        {linkError && <p role="alert">{linkError}</p>}
      </details>
    </section>}
    <button type="button" className="secondary phoneMore" onClick={onOpenPlanner}>전체 할 일 열기 <span aria-hidden="true">→</span></button>
  </div>;
}

// "YYYY-MM-DD" → "M월 D일 X요일". 문자열이 비어 있으면(첫 렌더 직후) 빈 문자열.
// new Date("YYYY-MM-DD")는 UTC로 해석되므로 숫자로 쪼개 로컬 날짜를 만든다.
function formatDayLabel(day) {
  const [y, m, d] = (day || "").split("-").map(Number);
  if (!y || !m || !d) return "";
  const weekday = "일월화수목금토"[new Date(y, m - 1, d).getDay()];
  return `${m}월 ${d}일 ${weekday}요일`;
}
