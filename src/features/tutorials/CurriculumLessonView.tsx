/**
 * @file src/features/tutorials/CurriculumLessonView.tsx
 * @description Renders deep, structured engineering lessons with MF IDE syntax-highlighted
 * code blocks, Big-O/comparison tables, Gotcha & Tip callouts, completion progress, and
 * interactive self-check quizzes.
 */
import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Circle,
  Clock,
  Copy,
  Lightbulb,
} from 'lucide-react';
import type { ThemePalette } from '../../types';
import { hexWithAlpha } from '../../data/themes';
import { getTokenColor, tokenizeDocument } from '../../utils/syntaxHighlighter';
import type { CurriculumBlock, CurriculumLesson } from './curriculumData';

interface CurriculumLessonViewProps {
  lesson: CurriculumLesson;
  palette: ThemePalette;
  completed: boolean;
  onToggleComplete: (lessonId: string) => void;
}

const InlineText: React.FC<{ text: string; palette: ThemePalette }> = ({ text, palette }) => {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return (
    <>
      {parts.map((part, idx) => {
        if (part.startsWith('**') && part.endsWith('**')) {
          return (
            <strong key={idx} className="font-semibold" style={{ color: palette.text }}>
              {part.slice(2, -2)}
            </strong>
          );
        }
        if (part.startsWith('`') && part.endsWith('`')) {
          return (
            <code
              key={idx}
              className="rounded px-1.5 py-0.5 font-mono text-[11.5px]"
              style={{
                backgroundColor: hexWithAlpha(palette.accent, 0.12),
                color: palette.accent,
              }}
            >
              {part.slice(1, -1)}
            </code>
          );
        }
        return <React.Fragment key={idx}>{part}</React.Fragment>;
      })}
    </>
  );
};

const HighlightedCodeBlock: React.FC<{
  language: string;
  filename?: string;
  code: string;
  palette: ThemePalette;
}> = ({ language, filename, code, palette }) => {
  const [copied, setCopied] = useState(false);
  const tokenized = useMemo(
    () => tokenizeDocument(code, language as never, false),
    [code, language]
  );

  const handleCopy = () => {
    void navigator.clipboard?.writeText(code);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1500);
  };

  return (
    <div
      className="overflow-hidden rounded-lg"
      style={{
        backgroundColor: palette.sidebarBg,
        border: `1px solid ${hexWithAlpha(palette.border, 0.35)}`,
      }}
    >
      <div
        className="flex items-center justify-between px-3.5 py-2 text-[11px]"
        style={{
          backgroundColor: hexWithAlpha(palette.surface, 0.55),
          borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.25)}`,
        }}
      >
        <div className="flex items-center gap-2">
          <span
            className="rounded px-1.5 py-0.5 font-mono text-[9.5px] font-semibold uppercase"
            style={{
              backgroundColor: hexWithAlpha(palette.accent, 0.15),
              color: palette.accent,
            }}
          >
            {language}
          </span>
          {filename && (
            <span className="font-mono text-[11px]" style={{ color: palette.muted }}>
              {filename}
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={handleCopy}
          className="flex cursor-pointer items-center gap-1 rounded px-2 py-0.5 text-[10.5px] transition-colors hover:bg-[var(--mf-hover-strong)]"
          style={{ color: copied ? '#34D399' : palette.muted }}
        >
          {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
          <span>{copied ? 'Copied' : 'Copy'}</span>
        </button>
      </div>
      <pre
        className="mf-no-scrollbar m-0 overflow-x-auto px-4 py-3.5 font-mono text-[12px] leading-[1.65]"
        style={{ color: palette.text }}
      >
        {tokenized.map((lineTokens, li) => (
          <div key={li} className="flex">
            <span
              className="w-7 shrink-0 select-none pr-3 text-right text-[10.5px] tabular-nums"
              style={{ color: hexWithAlpha(palette.muted, 0.42) }}
            >
              {li + 1}
            </span>
            <span className="min-w-0 flex-1">
              {lineTokens.length === 0
                ? ' '
                : lineTokens.map((tok, ti) => (
                    <span key={ti} style={{ color: getTokenColor(tok.kind, palette) }}>
                      {tok.value}
                    </span>
                  ))}
            </span>
          </div>
        ))}
      </pre>
    </div>
  );
};

export const CurriculumLessonView: React.FC<CurriculumLessonViewProps> = ({
  lesson,
  palette,
  completed,
  onToggleComplete,
}) => {
  const [selectedAnswer, setSelectedAnswer] = useState<number | null>(null);

  const renderBlock = (block: CurriculumBlock, idx: number) => {
    if (block.kind === 'text') {
      return (
        <p key={idx} className="text-[13px] leading-[1.72]" style={{ color: hexWithAlpha(palette.text, 0.9) }}>
          <InlineText text={block.body} palette={palette} />
        </p>
      );
    }
    if (block.kind === 'code') {
      return (
        <HighlightedCodeBlock
          key={idx}
          language={block.language}
          filename={block.filename}
          code={block.code}
          palette={palette}
        />
      );
    }
    if (block.kind === 'bullets') {
      return (
        <ul key={idx} className="space-y-2 pl-1">
          {block.items.map((item, i) => (
            <li key={i} className="flex items-start gap-2.5 text-[12.5px] leading-relaxed">
              <span
                className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full"
                style={{ backgroundColor: palette.accent }}
              />
              <span style={{ color: hexWithAlpha(palette.text, 0.88) }}>
                <strong className="font-semibold" style={{ color: palette.text }}>
                  {item.lead}:
                </strong>{' '}
                <InlineText text={item.detail} palette={palette} />
              </span>
            </li>
          ))}
        </ul>
      );
    }
    if (block.kind === 'table') {
      return (
        <div
          key={idx}
          className="overflow-x-auto rounded-lg"
          style={{ border: `1px solid ${hexWithAlpha(palette.border, 0.3)}` }}
        >
          <table className="w-full border-collapse text-left text-[12px]">
            <thead>
              <tr style={{ backgroundColor: hexWithAlpha(palette.surface, 0.65) }}>
                {block.headers.map((h) => (
                  <th
                    key={h}
                    className="px-3.5 py-2 text-[10.5px] font-semibold uppercase tracking-wider"
                    style={{
                      color: palette.muted,
                      borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.25)}`,
                    }}
                  >
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {block.rows.map((row, ri) => (
                <tr
                  key={ri}
                  style={{
                    backgroundColor: ri % 2 === 1 ? hexWithAlpha(palette.surface, 0.2) : 'transparent',
                    borderBottom:
                      ri < block.rows.length - 1
                        ? `1px solid ${hexWithAlpha(palette.border, 0.16)}`
                        : undefined,
                  }}
                >
                  {row.map((cell, ci) => (
                    <td
                      key={ci}
                      className={`px-3.5 py-2 ${ci === 0 ? 'font-mono text-[11.5px] font-medium' : ''}`}
                      style={{ color: ci === 0 ? palette.accent : hexWithAlpha(palette.text, 0.9) }}
                    >
                      {cell}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    }
    if (block.kind === 'gotcha') {
      return (
        <div
          key={idx}
          className="flex items-start gap-3 rounded-lg px-4 py-3"
          style={{
            backgroundColor: palette.isLight ? 'rgba(245, 158, 11, 0.09)' : 'rgba(245, 158, 11, 0.08)',
            borderLeft: '3px solid #F59E0B',
          }}
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
          <div className="space-y-0.5 text-[12.5px] leading-relaxed">
            <div className="font-semibold text-amber-400">{block.title}</div>
            <div style={{ color: hexWithAlpha(palette.text, 0.9) }}>
              <InlineText text={block.body} palette={palette} />
            </div>
          </div>
        </div>
      );
    }
    return (
      <div
        key={idx}
        className="flex items-start gap-3 rounded-lg px-4 py-3"
        style={{
          backgroundColor: palette.isLight ? 'rgba(16, 185, 129, 0.09)' : 'rgba(16, 185, 129, 0.08)',
          borderLeft: '3px solid #10B981',
        }}
      >
        <Lightbulb className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
        <div className="space-y-0.5 text-[12.5px] leading-relaxed">
          <div className="font-semibold text-emerald-400">{block.title}</div>
          <div style={{ color: hexWithAlpha(palette.text, 0.9) }}>
            <InlineText text={block.body} palette={palette} />
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-7">
      {/* Lesson Metadata & Objectives */}
      <div
        className="rounded-xl p-4"
        style={{
          backgroundColor: hexWithAlpha(palette.surface, 0.42),
          border: `1px solid ${hexWithAlpha(palette.border, 0.25)}`,
        }}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-[11px]">
            <span
              className="rounded px-2 py-0.5 font-semibold"
              style={{
                backgroundColor: hexWithAlpha(palette.accent, 0.16),
                color: palette.accent,
              }}
            >
              {lesson.level}
            </span>
            <span className="flex items-center gap-1" style={{ color: palette.muted }}>
              <Clock className="h-3 w-3" />
              {lesson.readTime}
            </span>
          </div>

          <button
            type="button"
            onClick={() => onToggleComplete(lesson.id)}
            className="flex cursor-pointer items-center gap-1.5 rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors"
            style={{
              backgroundColor: completed
                ? 'rgba(16, 185, 129, 0.16)'
                : hexWithAlpha(palette.bg, 0.55),
              color: completed ? '#34D399' : palette.muted,
            }}
          >
            {completed ? (
              <CheckCircle2 className="h-3.5 w-3.5" />
            ) : (
              <Circle className="h-3.5 w-3.5" />
            )}
            <span>{completed ? 'Completed' : 'Mark complete'}</span>
          </button>
        </div>

        <h2 className="mt-2.5 text-[18px] font-bold tracking-tight" style={{ color: palette.text }}>
          {lesson.title}
        </h2>
        <p className="mt-1 text-[12.5px]" style={{ color: palette.muted }}>
          {lesson.subtitle}
        </p>

        <div className="mt-3.5 flex flex-wrap gap-x-5 gap-y-1.5">
          {lesson.objectives.map((obj, i) => (
            <div key={i} className="flex items-center gap-1.5 text-[11.5px]" style={{ color: hexWithAlpha(palette.text, 0.85) }}>
              <Check className="h-3 w-3 shrink-0 text-emerald-400" />
              <span>{obj}</span>
            </div>
          ))}
        </div>
      </div>

      {/* Structured Sections */}
      {lesson.sections.map((sec) => (
        <section key={sec.id} className="space-y-3.5">
          <h3 className="text-[15px] font-semibold tracking-tight" style={{ color: palette.text }}>
            {sec.heading}
          </h3>
          <div className="space-y-3.5">{sec.blocks.map(renderBlock)}</div>
        </section>
      ))}

      {/* Interactive Self-Check Quiz */}
      {lesson.quiz && (
        <section
          className="space-y-3 rounded-xl p-4"
          style={{
            backgroundColor: hexWithAlpha(palette.surface, 0.4),
            border: `1px solid ${hexWithAlpha(palette.border, 0.28)}`,
          }}
        >
          <div className="text-[10.5px] font-semibold uppercase tracking-wider" style={{ color: palette.accent }}>
            Quick Check
          </div>
          <p className="text-[13px] font-medium" style={{ color: palette.text }}>
            {lesson.quiz.question}
          </p>
          <div className="space-y-1.5">
            {lesson.quiz.options.map((opt, idx) => {
              const isPicked = selectedAnswer === idx;
              const isCorrect = idx === lesson.quiz!.correctIndex;
              const showResult = selectedAnswer !== null;
              let bg = hexWithAlpha(palette.bg, 0.45);
              let border = hexWithAlpha(palette.border, 0.25);
              let textCol = palette.text;
              if (showResult && isCorrect) {
                bg = 'rgba(16, 185, 129, 0.14)';
                border = 'rgba(16, 185, 129, 0.5)';
                textCol = '#34D399';
              } else if (showResult && isPicked && !isCorrect) {
                bg = 'rgba(244, 63, 94, 0.14)';
                border = 'rgba(244, 63, 94, 0.5)';
                textCol = '#FDA4AF';
              }
              return (
                <button
                  key={idx}
                  type="button"
                  onClick={() => setSelectedAnswer(idx)}
                  className="flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-3 py-2 text-left text-[12px] transition-colors hover:bg-[var(--mf-hover)]"
                  style={{ backgroundColor: bg, border: `1px solid ${border}`, color: textCol }}
                >
                  <span className="font-mono text-[10.5px] opacity-70">{String.fromCharCode(65 + idx)}.</span>
                  <span>{opt}</span>
                </button>
              );
            })}
          </div>
          {selectedAnswer !== null && (
            <p className="pt-1 text-[12px] leading-relaxed" style={{ color: palette.muted }}>
              <strong style={{ color: selectedAnswer === lesson.quiz.correctIndex ? '#34D399' : '#FDA4AF' }}>
                {selectedAnswer === lesson.quiz.correctIndex ? 'Correct — ' : 'Not quite — '}
              </strong>
              {lesson.quiz.explanation}
            </p>
          )}
        </section>
      )}
    </div>
  );
};
