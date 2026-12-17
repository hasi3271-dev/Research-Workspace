"use client";

import { useEffect, useRef, useState } from "react";
import { localDay, mobileTodos, notionLink } from "../lib/mobile-todos";

const notionKey = "research-workspace:mobile-notion-link";
const done = item => item.status === "done" || Boolean(item.completed_at);

export default function MobileToday({ items, state, userId, onAdd, onToggle, signInPanel, onOpenPlanner }) {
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
      setNotice({ text: kind === "add" ? "할 일을 추가했어요." : "변경을 저장했어요." });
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

  return <div className="phoneHome">
    <section className="panel phoneCard" aria-labelledby="phone-today">
      <div className="phoneHeading">
        <div><span className="eyebrow">{day}</span><h2 id="phone-today">오늘 할 일</h2></div>
        {ready && <span className="badge">{completed}/{rows.length} 완료</span>}
      </div>
      {state.loading ? <p role="status">할 일을 불러오는 중이에요.</p>
        : !state.configured ? <p>워크스페이스 연결 설정이 필요해요.</p>
        : !state.signedIn ? <p>로그인하면 기존 할 일을 사용할 수 있어요.</p>
        : state.error ? <p role="alert">할 일을 불러오지 못했어요. 위의 Refresh로 다시 시도해 주세요.</p>
        : <>
          <form className="phoneInputRow" onSubmit={add}>
            <input aria-label="새 할 일" placeholder="오늘 할 일 빠르게 추가" value={title} maxLength={240}
              onChange={event => setTitle(event.target.value)} disabled={Boolean(busy)} />
            <button className="primary" type="submit" disabled={!title.trim() || Boolean(busy)}>{busy === "add" ? "저장 중" : "추가"}</button>
          </form>
          {rows.length === 0 && <p>오늘 등록된 할 일이 없어요.</p>}
          <ul className="phoneTasks">
            {rows.map(item => <li key={item.id}><label>
              <input type="checkbox" checked={done(item)} disabled={Boolean(busy)}
                onChange={event => { const checked = event.target.checked; submit(item.id, () => onToggle(item, checked)); }} />
              <span>{item.title || "제목 없는 할 일"}</span>
            </label></li>)}
          </ul>
        </>}
      {notice && <p role={notice.error ? "alert" : "status"}>{notice.text}</p>}
    </section>
    {state.configured && !state.loading && !state.signedIn && signInPanel}
    {state.signedIn && <section className="panel phoneCard" aria-labelledby="phone-papers">
      <h2 id="phone-papers">논문 바로가기</h2>
      {link && <a className="primary phoneLink" href={link} target="_blank" rel="noopener noreferrer">Notion 논문 페이지 열기 ↗</a>}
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
    <button type="button" className="secondary" onClick={onOpenPlanner}>전체 할 일 열기</button>
  </div>;
}
