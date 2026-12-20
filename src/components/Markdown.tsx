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

/** 큰 소제목(##)의 이름으로 그 묶음의 모양을 정한다 */
export function sectionKind(heading: string): string {
  const h = heading.replace(/[*=#]/g, '').trim();
  if (/핵심\s*메시지|중심\s*메시지|한\s*줄\s*요약|오늘의\s*말씀\s*요약/.test(h)) return 'sec-key';
  if (/기억할\s*문장|마음에\s*남은\s*문장|붙잡을\s*말씀|붙잡은\s*말씀/.test(h)) return 'sec-quote';
  if (/묵상\s*질문|나눔\s*질문|더\s*공부할\s*것/.test(h)) return 'sec-question';
  if (/^(응답\s*)?기도$|^마무리\s*기도$|^결단\s*기도$/.test(h)) return 'sec-prayer';
  if (/적용|결단/.test(h)) return 'sec-apply';
  return '';
}

export function Markdown({ text, onRef }: Props) {
  const lines = text.split('\n');
  // ## 소제목마다 묶어(section) 핵심 메시지·묵상 질문 같은 부분을 알아보기 쉽게 꾸민다
  const out: ReactNode[] = [];
  let blocks: ReactNode[] = out;
  const sections: { kind: string; blocks: ReactNode[] }[] = [];
  const openSection = (kind: string) => {
    flush();
    const sec = { kind, blocks: [] as ReactNode[] };
    sections.push(sec);
    out.push(sec as unknown as ReactNode); // 자리만 잡아 두고 끝에서 바꾼다
    blocks = sec.blocks;
  };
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
      // #·## = 큰 소제목, ### = 작은 소제목(대지), #### = 더 작은 것
      const level = Math.max(2, m[1].length);
      if (level === 2) openSection(sectionKind(m[2]));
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
  const rendered = out.map((b, i) => {
    const sec = sections.find((s) => (s as unknown) === b);
    return sec ? (
      <section key={`s${i}`} className={sec.kind || undefined}>
        {sec.blocks}
      </section>
    ) : (
      b
    );
  });
  return <div className="md">{rendered}</div>;
}
