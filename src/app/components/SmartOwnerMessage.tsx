"use client";

import React from 'react';

// 인라인 강조 파서:
// 1) **수동 굵게**
// 2) 문장 속 [강조단어] 또는 【강조단어】 -> 따뜻한 포인트 하이라이트 배지
// 3) 가격(예: 4,900원, 17,000원, 1만3천원, 3천원) -> 진한 브라운-테라코타 볼드
function renderInlineFormatted(text: string): React.ReactNode[] {
  if (!text) return [];

  const tokenRegex =
    /(\*\*[^*]+\*\*|\[[^\[\]\n]{1,28}\]|【[^【】\n]{1,28}】|\d{1,3}(?:,\d{3})+\s*원|\d+\s*만\s*(?:\d+\s*천\s*)?원|\d+\s*천\s*원)/g;

  const parts = text.split(tokenRegex);
  const nodes: React.ReactNode[] = [];
  let keySeq = 0;

  parts.forEach(part => {
    if (!part) return;

    // 1. **굵게**
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      nodes.push(
        <strong key={`b-${keySeq++}`} className="font-black text-[#2C1606]">
          {part.slice(2, -2)}
        </strong>
      );
      return;
    }

    // 2. [단골], [단골에게만], 【특가】 등 대괄호 포인트 강조
    if (
      (part.startsWith('[') && part.endsWith(']') && part.length > 2) ||
      (part.startsWith('【') && part.endsWith('】') && part.length > 2)
    ) {
      const inner = part.slice(1, -1).trim();
      if (inner) {
        nodes.push(
          <strong
            key={`br-${keySeq++}`}
            className="inline-block px-1.5 py-[0.5px] mx-[1px] rounded-md bg-amber-200/75 border border-amber-300/90 text-[#361604] font-extrabold leading-snug align-baseline"
          >
            {inner}
          </strong>
        );
        return;
      }
    }

    // 3. 가격 강조 (4,900원, 3천원 등)
    if (
      /^(\d{1,3}(?:,\d{3})+\s*원|\d+\s*만\s*(?:\d+\s*천\s*)?원|\d+\s*천\s*원)$/.test(part)
    ) {
      nodes.push(
        <strong key={`p-${keySeq++}`} className="font-extrabold text-[#8C2D0B]">
          {part}
        </strong>
      );
      return;
    }

    nodes.push(<React.Fragment key={`t-${keySeq++}`}>{part}</React.Fragment>);
  });

  return nodes;
}

function splitKeyValue(raw: string): { keyLabel: string; restValue: string } | null {
  const m =
    raw.match(/^([가-힣a-zA-Z0-9·\s+()/\-]{1,24}?)\s*[:：]\s+(.+)$/) ||
    raw.match(/^([가-힣][가-힣a-zA-Z0-9·\s+()/\-]{0,22}?)\s*[:：]\s*(.+)$/);
  if (!m) return null;
  if (/^https?$/i.test(m[1].trim())) return null;
  return { keyLabel: m[1].trim(), restValue: m[2].trim() };
}

export default function SmartOwnerMessage({ text }: { text: string }) {
  const rawLines = String(text || '').split(/\r?\n/);
  const nonEmptyLines = rawLines.map(l => l.trim()).filter(Boolean);

  // 줄바꿈(엔터) 없이 한 덩어리로 길게 적힌 안내글(예: '단골할래요?')은 문장 단위로 자연스럽게 줄 간격을 나누어 가독성 향상
  let lines = rawLines;
  if (nonEmptyLines.length === 1 && nonEmptyLines[0].length >= 45) {
    const splitSentences = nonEmptyLines[0]
      .split(/(?<=[.!?])\s+(?=[가-힣A-Za-z0-9\[【"'])/)
      .map(s => s.trim())
      .filter(Boolean);
    if (splitSentences.length >= 2) {
      lines = splitSentences;
    }
  }

  const isAutoSplitParagraph = lines !== rawLines;
  const elements: React.ReactNode[] = [];

  let prevKind: 'init' | 'blank' | 'heading' | 'bullet' | 'caution' | 'subnote' | 'paragraph' =
    'init';

  lines.forEach((rawLine, idx) => {
    const trimmed = rawLine.trim();

    // 빈 줄 처리: 소제목 바로 다음 빈 줄이나 연속 빈 줄은 과하게 벌어지지 않도록 정리
    if (!trimmed) {
      if (prevKind !== 'init' && prevKind !== 'blank' && prevKind !== 'heading') {
        elements.push(<div key={`sp-${idx}`} className="h-2" />);
        prevKind = 'blank';
      }
      return;
    }

    // 1. 소제목 줄: ■, □, ◆, ▶, ● 또는 단독 [소제목] / 【소제목】
    const headingSymbolMatch = trimmed.match(/^[■□◆◈▶●▪]\s*(.+)$/);
    const bracketOnlyMatch = !headingSymbolMatch ? trimmed.match(/^(\[[^\[\]]+\]|【[^【】]+】)$/) : null;

    if (headingSymbolMatch || bracketOnlyMatch) {
      let headingBody = headingSymbolMatch
        ? headingSymbolMatch[1].trim()
        : trimmed.slice(1, -1).trim();
      let hasMustRead = false;

      if (/\(\s*필독\s*\)\s*$/.test(headingBody)) {
        hasMustRead = true;
        headingBody = headingBody.replace(/\(\s*필독\s*\)\s*$/, '').trim();
      }

      const isFirstBlock = prevKind === 'init';
      elements.push(
        <div
          key={`hd-${idx}`}
          className={`${
            isFirstBlock ? 'mt-0.5' : 'mt-3.5 pt-3 border-t border-amber-200/80'
          } mb-2 flex items-center gap-1.5 flex-wrap`}
        >
          <span className="w-1.5 h-3.5 rounded-sm bg-amber-600 shrink-0" />
          <span className="text-[14px] sm:text-[14.5px] font-black text-[#361A05] tracking-tight break-keep">
            {renderInlineFormatted(headingBody)}
          </span>
          {hasMustRead && (
            <span className="px-1.5 py-0.5 rounded-md bg-rose-100 border border-rose-200 text-rose-800 text-[10.5px] font-extrabold leading-none">
              필독
            </span>
          )}
        </div>
      );
      prevKind = 'heading';
      return;
    }

    // 2. 중요·주의사항 줄: ★, ☆, ※, ! 로 시작
    const cautionMatch = trimmed.match(/^([★☆※!❗])\s*(.+)$/);
    if (cautionMatch) {
      const symbol = cautionMatch[1];
      const body = cautionMatch[2].trim();
      const kv = splitKeyValue(body);

      elements.push(
        <div
          key={`ct-${idx}`}
          className="mt-2 px-3 py-2 rounded-xl bg-amber-100/60 border border-amber-300/75 text-[12.8px] sm:text-[13px] leading-relaxed text-[#451A03] flex items-start gap-1.5"
        >
          <span className="font-black text-[#B45309] shrink-0 mt-[0.5px]">{symbol}</span>
          <div className="min-w-0 flex-1 break-keep">
            {kv ? (
              <>
                <strong className="font-black text-[#6B210B]">{kv.keyLabel} : </strong>
                <span className="font-semibold text-[#4A2208]">
                  {renderInlineFormatted(kv.restValue)}
                </span>
              </>
            ) : (
              <span className="font-bold text-[#5C2309]">{renderInlineFormatted(body)}</span>
            )}
          </div>
        </div>
      );
      prevKind = 'caution';
      return;
    }

    // 3. 괄호 부가설명 단독 줄: (명절 떡국 베이스 강추), (미입금 시 자동 취소) 등
    if (/^\([^()]+\)$/.test(trimmed)) {
      elements.push(
        <p
          key={`sub-${idx}`}
          className={`${
            prevKind === 'bullet' ? 'pl-3.5 -mt-0.5' : ''
          } text-[12.3px] sm:text-[12.5px] font-semibold text-amber-800/80 leading-snug mb-1 break-keep`}
        >
          {renderInlineFormatted(trimmed)}
        </p>
      );
      prevKind = 'subnote';
      return;
    }

    // 4. 항목 줄: >, •, ·, - 로 시작하는 줄
    const bulletMatch = trimmed.match(/^[>〉»•·\-]\s*(.+)$/);
    if (bulletMatch) {
      const body = bulletMatch[1].trim();
      const kv = splitKeyValue(body);

      elements.push(
        <div
          key={`bl-${idx}`}
          className="mt-1 flex items-start gap-1.5 text-[13.3px] sm:text-[13.5px] leading-relaxed"
        >
          <span className="text-amber-600 font-black select-none shrink-0 mt-[1px]">•</span>
          <div className="min-w-0 flex-1 break-keep">
            {kv ? (
              <>
                <strong className="font-extrabold text-[#2B1505]">{kv.keyLabel}</strong>
                <span className="font-bold text-amber-800/70 mx-1">:</span>
                <span className="font-semibold text-[#4A2508]">
                  {renderInlineFormatted(kv.restValue)}
                </span>
              </>
            ) : (
              <span className="font-semibold text-[#3F2008]">{renderInlineFormatted(body)}</span>
            )}
          </div>
        </div>
      );
      prevKind = 'bullet';
      return;
    }

    // 5. 기호 없이 '항목명 : 설명' 형태인 줄 (예: 픽업 장소 : 꽃육점-HANOOK)
    const plainKv = splitKeyValue(trimmed);
    if (plainKv) {
      elements.push(
        <p
          key={`kv-${idx}`}
          className="mt-1 text-[13.3px] sm:text-[13.5px] leading-relaxed break-keep"
        >
          <strong className="font-extrabold text-[#2B1505]">{plainKv.keyLabel}</strong>
          <span className="font-bold text-amber-800/70 mx-1">:</span>
          <span className="font-semibold text-[#4A2508]">
            {renderInlineFormatted(plainKv.restValue)}
          </span>
        </p>
      );
      prevKind = 'paragraph';
      return;
    }

    // 6. 일반 안내 문장
    elements.push(
      <p
        key={`p-${idx}`}
        className="text-[13.5px] font-medium text-[#4A260A] leading-relaxed break-keep"
      >
        {renderInlineFormatted(trimmed)}
      </p>
    );
    prevKind = 'paragraph';
  });

  return <div className={isAutoSplitParagraph ? 'space-y-1.5' : 'space-y-0.5'}>{elements}</div>;
}
