// 아주 작은 마크다운 표시기 — 제목, 목록, 체크박스, 인용, 굵게, ==표시==, 성경 구절 자동 링크
import { Fragment, type ReactNode } from 'react';
import { findReferences, formatReference, type BibleRef } from '../lib/bible';
import { Icon } from './Icon';

interface Props {
  text: string;
  onRef?: (ref: BibleRef) => void;
}

/** ==표시== 는 형광펜으로, 그 안쪽은 평소처럼 */
function inline(text: string, onRef: Props['onRef'], keyBase: string): ReactNode[] {
  const out: ReactNode[] = [];
  text.split(/(==[^=\n]+?==)/g).forEach((part, i) => {
    if (/^==[^=\n]+?==$/.test(part))
      out.push(
        <mark key={`${keyBase}m${i}`} className="hl-mark" title="표시한 부분 — 누르면 바로 질문할 수 있어요">
          {inlineBase(part.slice(2, -2), onRef, `${keyBase}m${i}`)}
        </mark>,
      );
    else if (part) out.push(...inlineBase(part, onRef, `${keyBase}p${i}`));
  });
  return out;
}

function inlineBase(text: string, onRef: Props['onRef'], keyBase: string): ReactNode[] {
  const out: ReactNode[] = [];
  const refs = onRef ? findReferences(text) : [];
  let pos = 0;
  const pushText = (s: string, k: string) => {
    // **굵게**
    s.split(/(\*\*[^*]+\*\*)/g).forEach((part, i) => {
      if (/^\*\*[^*]+\*\*$/.test(part)) out.push(<strong key={`${k}b${i}`}>{part.slice(2, -2)}</strong>);
      else if (part) out.push(<Fragment key={`${k}t${i}`}>{part}</Fragment>);
    });
  };
  refs.forEach((r, i) => {
    pushText(text.slice(pos, r.index), `${keyBase}-${i}`);
    out.push(
      <button
        key={`${keyBase}-r${i}`}
        className="ref-link"
        title={`${formatReference(r.ref)} 열기`}
        onClick={() => onRef?.(r.ref)}
      >
        {text.slice(r.index, r.index + r.length)}
      </button>,
    );
    pos = r.index + r.length;
  });
  pushText(text.slice(pos), `${keyBase}-end`);
  return out;
}

export function Markdown({ text, onRef }: Props) {
  const lines = text.split('\n');
  const blocks: ReactNode[] = [];
  let list: { ordered: boolean; items: ReactNode[] } | null = null;
  const flush = () => {
    if (!list) return;
    const Tag = list.ordered ? 'ol' : 'ul';
    blocks.push(<Tag key={`l${blocks.length}`}>{list.items}</Tag>);
    list = null;
  };

  lines.forEach((line, i) => {
    const k = `k${i}`;
    let m: RegExpMatchArray | null;
    if ((m = line.match(/^(#{1,4})\s+(.*)$/))) {
      flush();
      const level = Math.min(4, m[1].length + 1);
      const H = `h${level}` as 'h2';
      blocks.push(<H key={k}>{inline(m[2], onRef, k)}</H>);
    } else if ((m = line.match(/^\s*[-*•]\s+\[( |x|X)\]\s+(.*)$/))) {
      if (!list || list.ordered) (flush(), (list = { ordered: false, items: [] }));
      list!.items.push(
        <li key={k} className={`check ${m[1] !== ' ' ? 'done' : ''}`}>
          <span className="box">{m[1] !== ' ' ? <Icon name="check" size={12} /> : null}</span>
          {inline(m[2], onRef, k)}
        </li>,
      );
    } else if ((m = line.match(/^\s*[-*•]\s+(.*)$/))) {
      if (!list || list.ordered) (flush(), (list = { ordered: false, items: [] }));
      list!.items.push(<li key={k}>{inline(m[1], onRef, k)}</li>);
    } else if ((m = line.match(/^\s*\d+[.)]\s+(.*)$/))) {
      if (!list || !list.ordered) (flush(), (list = { ordered: true, items: [] }));
      list!.items.push(<li key={k}>{inline(m[1], onRef, k)}</li>);
    } else if ((m = line.match(/^>\s?(.*)$/))) {
      flush();
      blocks.push(<blockquote key={k}>{inline(m[1], onRef, k)}</blockquote>);
    } else if (/^\s*(-{3,}|\*{3,})\s*$/.test(line)) {
      flush();
      blocks.push(<hr key={k} />);
    } else if (line.trim() === '') {
      flush();
    } else {
      flush();
      blocks.push(<p key={k}>{inline(line, onRef, k)}</p>);
    }
  });
  flush();
  return <div className="md">{blocks}</div>;
}
