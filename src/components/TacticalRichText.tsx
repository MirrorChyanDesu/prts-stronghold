// 青逝痕 Tenkinoko 制作
import React, { useMemo } from 'react';
import { tokenizeTacticalText } from '../shared/tacticalTextHighlight';

export function TacticalRichText({
  text,
  classPrefix = 'prts-hl',
  extraPrefix,
  preserveDerivedBadge = true,
}: {
  text: string;
  classPrefix?: string;
  extraPrefix?: string;
  preserveDerivedBadge?: boolean;
}) {
  const { derived, body } = useMemo(() => {
    const match = text.match(/^【推导】\s*/);
    if (!match) return { derived: false, body: text };
    return { derived: preserveDerivedBadge, body: text.slice(match[0].length) };
  }, [text, preserveDerivedBadge]);

  const segments = useMemo(() => tokenizeTacticalText(body), [body]);
  if (!derived && segments.length === 0) return null;

  return (
    <>
      {derived && <span className="badge-derived ak-skew-tag">推导</span>}
      {segments.map((seg, idx) => {
        if (seg.tone === 'plain') {
          return <React.Fragment key={idx}>{seg.text}</React.Fragment>;
        }
        const cls = extraPrefix
          ? `${classPrefix}-${seg.tone} ${extraPrefix}-${seg.tone}`
          : `${classPrefix}-${seg.tone}`;
        return (
          <span key={idx} className={cls} data-hl-tone={seg.tone}>
            {seg.text}
          </span>
        );
      })}
    </>
  );
}
