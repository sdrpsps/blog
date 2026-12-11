import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';

/** Educational character-level BPE, not a production tokenizer. */
export type WeightedText = { text: string; count: number };
export type MergeRule = { left: string; right: string; rank: number };
export type PairCount = { left: string; right: string; count: number };
export type TrainingFrame = {
  rows: { tokens: string[]; count: number }[];
  vocab: string[];
  rules: MergeRule[];
  pairs: PairCount[];
  next: PairCount | null;
  stop: 'target' | 'no-pairs' | null;
};
export type EncodingCandidate = {
  index: number;
  left: string;
  right: string;
  rank: number | null;
};
export type EncodingFrame = {
  tokens: string[];
  candidates: EncodingCandidate[];
  next: EncodingCandidate | null;
};

const pairKey = (left: string, right: string) => JSON.stringify([left, right]);

export const DEFAULT_CORPUS: readonly WeightedText[] = [
  { text: 'abcabc', count: 4 },
  { text: 'ab', count: 3 },
  { text: 'abc', count: 1 },
];

const ARTICLE_CORPUS: readonly WeightedText[] = [
  { text: 'ABCD', count: 3 },
  { text: 'AB', count: 2 },
  { text: 'CD', count: 1 },
];

// Fictional ranks for teaching, NOT verified o200k_base ranks.
export const CHINESE_RULES: readonly MergeRule[] = [
  { left: '天', right: '天', rank: 1 },
  { left: '很', right: '好', rank: 2 },
  { left: '今', right: '天', rank: 3 },
  { left: '天', right: '气', rank: 4 },
];
export const RECURSIVE_RULES: readonly MergeRule[] = [
  { left: 'A', right: 'B', rank: 1 },
  { left: 'C', right: 'D', rank: 2 },
  { left: 'B', right: 'C', rank: 3 },
  { left: 'AB', right: 'CD', rank: 4 },
];
export const JUMP_RULES: readonly MergeRule[] = [
  { left: 'E', right: 'F', rank: 1 },
  { left: 'B', right: 'C', rank: 2 },
  { left: 'D', right: 'E', rank: 3 },
  { left: 'A', right: 'B', rank: 4 },
  { left: 'C', right: 'D', rank: 5 },
];

/** Replace every non-overlapping occurrence of a selected pair. */
function mergeAll(tokens: readonly string[], left: string, right: string): string[] {
  const out: string[] = [];
  for (let i = 0; i < tokens.length; i++) {
    if (tokens[i] === left && tokens[i + 1] === right) {
      out.push(left + right);
      i++;
    } else {
      out.push(tokens[i]);
    }
  }
  return out;
}

/** Each corpus entry is already an independent pre-tokenized piece. */
export function buildTrainingFrames(
  corpus: readonly WeightedText[],
  targetVocabSize: number,
): TrainingFrame[] {
  if (!Number.isSafeInteger(targetVocabSize) || targetVocabSize < 1) {
    throw new Error('目标词表大小必须是正整数。');
  }
  if (corpus.length === 0 || corpus.some(r => !r.text || !Number.isSafeInteger(r.count) || r.count < 1)) {
    throw new Error('语料不能为空，出现次数必须是正整数。');
  }
  let rows = corpus.map(r => ({ tokens: Array.from(r.text), count: r.count }));
  const vocab = [...new Set(rows.flatMap(r => r.tokens))];
  if (targetVocabSize < vocab.length) {
    throw new Error(`目标词表大小不能小于基础字符数量（${vocab.length}）。`);
  }
  const known = new Set(vocab);
  const rules: MergeRule[] = [];
  const frames: TrainingFrame[] = [];
  while (true) {
    const counts = new Map<string, PairCount>();
    for (const row of rows) {
      for (let i = 0; i + 1 < row.tokens.length; i++) {
        const left = row.tokens[i], right = row.tokens[i + 1];
        const key = pairKey(left, right);
        const previous = counts.get(key);
        if (previous) previous.count += row.count;
        else counts.set(key, { left, right, count: row.count });
      }
    }
    // Stable sorting: tied counts follow first appearance in the corpus.
    const pairs = [...counts.values()].sort((a, b) => b.count - a.count);
    const candidate = pairs.find(p => !known.has(p.left + p.right)) ?? null;
    const stop = vocab.length >= targetVocabSize ? 'target' : candidate ? null : 'no-pairs';
    const next = stop ? null : candidate;
    frames.push({ rows, vocab: [...vocab], rules: [...rules], pairs, next, stop });
    if (!next) return frames;
    const { left, right } = next;
    rows = rows.map(row => ({ ...row, tokens: mergeAll(row.tokens, left, right) }));
    known.add(left + right);
    vocab.push(left + right);
    rules.push({ left, right, rank: rules.length + 1 });
  }
}

/**
 * Explicit-pair, leftmost-tie greedy BPE on ONE piece. For teaching we show
 * every merge, even if the complete piece could hit a real tokenizer's cache.
 */
export function buildEncodingFrames(text: string, rules: readonly MergeRule[]): EncodingFrame[] {
  const ranks = new Map<string, number>();
  for (const rule of rules) {
    if (!rule.left || !rule.right || !Number.isSafeInteger(rule.rank) || rule.rank < 0) {
      throw new Error('合并规则需要非空 Token 和非负整数排名。');
    }
    const key = pairKey(rule.left, rule.right);
    if (ranks.has(key)) throw new Error(`重复的合并规则：${rule.left} + ${rule.right}`);
    ranks.set(key, rule.rank);
  }
  let tokens = Array.from(text);
  const frames: EncodingFrame[] = [];
  while (true) {
    const candidates: EncodingCandidate[] = [];
    let next: EncodingCandidate | null = null;
    for (let index = 0; index + 1 < tokens.length; index++) {
      const left = tokens[index], right = tokens[index + 1];
      const rank = ranks.get(pairKey(left, right)) ?? null;
      const candidate = { index, left, right, rank };
      candidates.push(candidate);
      if (rank !== null && (next === null || rank < next.rank!)) next = candidate;
    }
    frames.push({ tokens, candidates, next });
    if (!next) return frames;
    const { index, left, right } = next;
    tokens = [...tokens.slice(0, index), left + right, ...tokens.slice(index + 2)];
  }
}

export type BpeTrainingDemoProps = {
  corpus?: readonly WeightedText[];
  targetVocabSize?: number;
  title?: string;
};
export type BpeEncodingDemoProps = {
  text?: string;
  rules?: readonly MergeRule[];
  title?: string;
};

function TokenSequence({ tokens, selected = [] }: {
  tokens: readonly string[]; selected?: readonly number[];
}) {
  return (
    <div className="bpe-tokens" aria-label={`Token 序列：${tokens.join(' | ') || '空'}`}>
      {tokens.length === 0 && <span className="bpe-muted">空序列</span>}
      {tokens.map((token, i) => (
        <span key={i} className={`bpe-token ${Array.from(token).length > 1 ? 'bpe-token-merged' : ''} ${selected.includes(i) ? 'bpe-token-selected' : ''}`}>
          {token.replaceAll(' ', '␣').replaceAll('\n', '↵').replaceAll('\t', '⇥')}
        </span>
      ))}
    </div>
  );
}

function DemoCard({ title, subtitle, children }: {
  title: string; subtitle: string; children: ReactNode;
}) {
  return (
    <section className="bpe-demo" aria-label={title}>
      <header className="bpe-header">
        <h3>{title}</h3>
        <p>{subtitle}</p>
      </header>
      {children}
    </section>
  );
}

function StepControls({ step, last, onStep, nextLabel = '合并这一对' }: {
  step: number; last: number; onStep: (step: number) => void; nextLabel?: string;
}) {
  return (
    <div className="bpe-controls">
      <button type="button" className="bpe-button bpe-secondary" onClick={() => onStep(Math.max(0, step - 1))} disabled={step === 0}>上一步</button>
      <button type="button" className="bpe-button bpe-primary" onClick={() => onStep(step === last ? 0 : step + 1)} disabled={last === 0}>
        {step === last ? '重新演示' : nextLabel}
      </button>
    </div>
  );
}

function Progress({ step, last, finishedLabel }: {
  step: number; last: number; finishedLabel: string;
}) {
  return (
    <div className="bpe-progress">
      <div className="bpe-line">
        <strong>{step === last ? finishedLabel : `第 ${step + 1} 轮`}</strong>
        <span className="bpe-muted">已合并 {step} / {last} 轮</span>
      </div>
      <progress aria-label="演示进度" value={last === 0 ? 1 : step} max={last || 1} />
    </div>
  );
}

function TrainingSteps({ frames }: { frames: ReturnType<typeof buildTrainingFrames> }) {
  const [step, setStep] = useState(0);
  const last = frames.length - 1;
  const frame = frames[step];
  const next = frame.next;
  const maxCount = frame.pairs[0]?.count || 1;
  return (
    <>
      <Progress step={step} last={last} finishedLabel="训练完成" />
      <div className="bpe-section">
        <div className="bpe-line"><h4>当前语料序列</h4><span className="bpe-muted">出现次数</span></div>
        {frame.rows.map((row, i) => {
          const selected: number[] = [];
          if (next) {
            for (let index = 0; index + 1 < row.tokens.length; index++) {
              if (row.tokens[index] === next.left && row.tokens[index + 1] === next.right) {
                selected.push(index, index + 1);
                index++;
              }
            }
          }
          return (
            <div key={i} className="bpe-corpus-row">
              <TokenSequence tokens={row.tokens} selected={selected} />
              <span className="bpe-count">× {row.count}</span>
            </div>
          );
        })}
      </div>
      <div className="bpe-section">
        <h4>统计相邻 Token 对</h4>
        {frame.pairs.length === 0 && <p className="bpe-muted">没有相邻组合。</p>}
        {frame.pairs.map((pair, i) => {
          const isNext = next?.left === pair.left && next?.right === pair.right;
          return (
            <div key={i} className={`bpe-frequency ${isNext ? 'bpe-frequency-active' : ''}`}>
              <span className="bpe-pair-label">{pair.left} + {pair.right}</span>
              <span className="bpe-bar" aria-hidden="true"><span style={{ width: `${100 * pair.count / maxCount}%` }} /></span>
              <span className="bpe-count">{pair.count} 次</span>
            </div>
          );
        })}
      </div>
      <div className="bpe-callout" aria-live="polite">
        {next ? <><span>出现 {next.count} 次 · 学为第 {step + 1} 条规则</span><strong>{next.left} + {next.right} → {next.left + next.right}</strong></>
          : <><span>训练结束</span><strong>{frame.stop === 'target' ? '达到目标词表大小' : '没有可新增的合并组合'}</strong></>}
      </div>
      <StepControls step={step} last={last} onStep={setStep} nextLabel="合并并记下规则" />
      <div className="bpe-section">
        <div className="bpe-line"><h4>当前词表</h4><strong className="bpe-count">{frame.vocab.length} 个 Token</strong></div>
        <div className="bpe-vocab">
          {frame.vocab.map((token, id) => (
            <span key={id} className={`bpe-vocab-item ${step > 0 && id === frame.vocab.length - 1 ? 'bpe-vocab-new' : ''}`}>
              <strong>{token}</strong><small>ID {id}</small>
            </span>
          ))}
        </div>
        <h4>合并优先级</h4>
        {frame.rules.length ? <RuleList rules={frame.rules} /> : <p className="bpe-muted">每完成一次合并，就会在这里记下一条规则。</p>}
      </div>
      <p className="bpe-note">本例从字符开始。并列时取语料中先出现的组合，同一片段内从左到右合并互不重叠的配对。</p>
    </>
  );
}

export function BpeTrainingDemo({ corpus = DEFAULT_CORPUS, targetVocabSize = 6, title = 'BPE 训练过程' }: BpeTrainingDemoProps) {
  // Key by content so changing props resets the step, but a parent re-render does not.
  const modelKey = JSON.stringify([corpus, targetVocabSize]);
  const result = useMemo(() => {
    try { return { frames: buildTrainingFrames(corpus, targetVocabSize), error: null }; }
    catch (e) { return { frames: null, error: e instanceof Error ? e.message : String(e) }; }
  }, [corpus, targetVocabSize]);
  return (
    <DemoCard title={title} subtitle="统计频率 → 合并 → 扩充词表 → 重新统计">
      {result.frames ? <TrainingSteps key={modelKey} frames={result.frames} /> : <p role="alert" className="bpe-note">{result.error}</p>}
    </DemoCard>
  );
}

export function BpeArticleTraining() {
  return <BpeTrainingDemo corpus={ARTICLE_CORPUS} targetVocabSize={7} title="从语料学出合并规则" />;
}

function RuleList({ rules, frame }: { rules: readonly MergeRule[]; frame?: EncodingFrame }) {
  return (
    <ul className="bpe-rules">
      {[...rules].sort((a, b) => a.rank - b.rank).map(rule => {
        const active = frame?.next?.left === rule.left && frame.next.right === rule.right;
        const adjacent = frame?.candidates.some(candidate => candidate.left === rule.left && candidate.right === rule.right);
        return (
          <li key={pairKey(rule.left, rule.right)} className={`bpe-candidate ${active ? 'bpe-candidate-active' : ''}`}>
            <span><b>#{rule.rank}</b> {rule.left} + {rule.right} → {rule.left + rule.right}</span>
            {frame && <span>{active ? '本轮选中' : adjacent ? '当前相邻' : '当前不相邻'}</span>}
          </li>
        );
      })}
    </ul>
  );
}

function EncodingSteps({ frames, rules, vocab }: {
  frames: EncodingFrame[]; rules: readonly MergeRule[]; vocab?: readonly string[];
}) {
  const [step, setStep] = useState(0);
  const last = frames.length - 1;
  const frame = frames[step];
  const next = frame.next;
  return (
    <>
      <Progress step={step} last={last} finishedLabel="分词完成" />
      <div className="bpe-section">
        <div className="bpe-line"><h4>当前 Token 序列</h4><strong className="bpe-count">{frame.tokens.length} 个</strong></div>
        <TokenSequence tokens={frame.tokens} selected={next ? [next.index, next.index + 1] : []} />
      </div>
      <div className="bpe-callout" aria-live="polite">
        {next ? <><span>本轮按规则 #{next.rank} 合并</span><strong>{next.left} + {next.right} → {next.left + next.right}</strong></>
          : <><span>{frame.candidates.length ? '相邻组合均未命中规则' : '没有相邻组合'}</span><strong>{frame.tokens.join(' | ') || '空序列'}</strong></>}
      </div>
      <StepControls step={step} last={last} onStep={setStep} />
      {!next && vocab && (
        <div className="bpe-section" aria-live="polite">
          <h4>查词表，输出 Token ID</h4>
          <div className="bpe-vocab">
            {frame.tokens.map((token, i) => (
              <span key={i} className="bpe-vocab-item"><strong>{token}</strong><small>ID {vocab.indexOf(token)}</small></span>
            ))}
          </div>
          <strong className="bpe-output">[{frame.tokens.map(token => vocab.indexOf(token)).join(', ')}]</strong>
        </div>
      )}
      <div className="bpe-section">
        <div className="bpe-line"><h4>合并规则</h4><span className="bpe-muted">序号越小，优先级越高</span></div>
        {rules.length ? <RuleList rules={rules} frame={frame} /> : <p className="bpe-muted">没有预设规则。</p>}
      </div>
      {frame.candidates.length > 0 && (
        <details className="bpe-details">
          <summary>查看当前相邻组合（{frame.candidates.length}）</summary>
          <ul className="bpe-rules">
            {frame.candidates.map(candidate => (
              <li key={candidate.index} className={`bpe-candidate ${next?.index === candidate.index ? 'bpe-candidate-active' : ''}`}>
                <span>{candidate.left} + {candidate.right}</span>
                <span>{next?.index === candidate.index ? `#${candidate.rank} · 本轮选中` : candidate.rank === null ? '无匹配规则' : `#${candidate.rank}`}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
      {!vocab && <p className="bpe-note">字符级示例，使用教学规则。输入视为一个片段，有多处命中同一规则时先合并最左边。</p>}
    </>
  );
}

export function BpeEncodingDemo({ text = '今天天气很好', rules = CHINESE_RULES, title = 'BPE 分词过程' }: BpeEncodingDemoProps) {
  const modelKey = JSON.stringify([text, rules]);
  const result = useMemo(() => {
    try { return { frames: buildEncodingFrames(text, rules), error: null }; }
    catch (e) { return { frames: null, error: e instanceof Error ? e.message : String(e) }; }
  }, [text, rules]);
  return (
    <DemoCard title={title} subtitle="查询合并排名 → 优先合并 → 更新相邻组合">
      {result.frames ? <EncodingSteps key={modelKey} frames={result.frames} rules={rules} /> : <p role="alert" className="bpe-note">{result.error}</p>}
    </DemoCard>
  );
}

export function BpeTrainedEncodingDemo() {
  const { rules, vocab } = buildTrainingFrames(ARTICLE_CORPUS, 7).at(-1)!;
  return (
    <DemoCard title="用刚学出的规则编码 ABCDAB" subtitle="输入一个新片段，按优先级合并，再把剩下的 Token 查表转成 ID。">
      <EncodingSteps frames={buildEncodingFrames('ABCDAB', rules)} rules={rules} vocab={vocab} />
    </DemoCard>
  );
}

const INPUT_PIECES = ['你好', '，', '今天来学', ' BPE', ' 吧', '！'];

export function BpeInputPieces() {
  const [step, setStep] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [enteredView, setEnteredView] = useState(false);
  const player = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const stopForReducedMotion = () => { if (motion.matches) setPlaying(false); };
    stopForReducedMotion();
    motion.addEventListener('change', stopForReducedMotion);
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.intersectionRatio < 0.3) return;
      setEnteredView(true);
      observer.disconnect();
    }, { threshold: 0.3 });
    if (player.current) observer.observe(player.current);
    return () => {
      observer.disconnect();
      motion.removeEventListener('change', stopForReducedMotion);
    };
  }, []);

  useEffect(() => {
    if (!enteredView || !playing) return;
    const timer = window.setTimeout(() => setStep((step + 1) % INPUT_PIECES.length), 1000);
    return () => window.clearTimeout(timer);
  }, [enteredView, playing, step]);

  const encoder = new TextEncoder();
  return (
    <DemoCard title="从文本到字节" subtitle="预分词先切出片段，BPE 在每个片段内合并字节。">
      <div className="bpe-byte-pieces" role="group" aria-label={`选择片段：${INPUT_PIECES.join('')}`}>
        {INPUT_PIECES.map((piece, index) => (
          <button
            key={piece}
            type="button"
            className="bpe-button bpe-secondary"
            aria-pressed={step === index}
            onClick={() => { setPlaying(false); setStep(index); }}
          >{piece.replaceAll(' ', '␣')}</button>
        ))}
      </div>
      <div ref={player}>
        <div className="bpe-byte-stage" aria-live={playing ? 'off' : 'polite'}>
          <div className="bpe-line bpe-byte-caption">
            <span>UTF-8 字节（十六进制）</span><span>片段 {step + 1} / {INPUT_PIECES.length}</span>
          </div>
          <div className="bpe-byte-groups" key={step}>
            {Array.from(INPUT_PIECES[step], (character, index) => (
              <div key={index}>
                <span className="bpe-byte-character">{character === ' ' ? '␣' : character}</span>
                <code className={character === ' ' ? 'bpe-byte-space' : undefined}>
                  {Array.from(encoder.encode(character), byte => byte.toString(16).toUpperCase().padStart(2, '0')).join(' ')}
                </code>
              </div>
            ))}
          </div>
        </div>
        <div className="bpe-byte-footer">
          <p className="bpe-muted">␣ 表示空格，对应字节 <code>20</code>。</p>
          <button type="button" className="bpe-button bpe-secondary" onClick={() => {
            setEnteredView(true);
            setPlaying(!playing);
          }}>{playing ? '暂停' : '播放'}</button>
        </div>
      </div>
    </DemoCard>
  );
}

const PRESETS = [
  { name: '中文分词', text: '今天天气很好', rules: CHINESE_RULES },
  { name: '递归合并', text: 'ABCD', rules: RECURSIVE_RULES },
  { name: '合并位置跳跃', text: 'ABCDEF', rules: JUMP_RULES },
] as const;

/** Optional preset switcher for a standalone article playground. */
export function BpePlayground() {
  const [preset, setPreset] = useState(0);
  const [text, setText] = useState<string>(PRESETS[0].text);
  const selected = PRESETS[preset];
  const frames = useMemo(() => buildEncodingFrames(text, selected.rules), [text, selected.rules]);
  return (
    <DemoCard title="逐步分词" subtitle="查询合并排名 → 优先合并 → 更新相邻组合">
      <div className="bpe-settings">
        <div className="bpe-presets" role="group" aria-label="选择教学示例">
          {PRESETS.map((example, index) => (
            <button
              key={example.name}
              type="button"
              className="bpe-button bpe-secondary"
              aria-pressed={index === preset}
              onClick={() => { setPreset(index); setText(example.text); }}
            >{example.name}</button>
          ))}
        </div>
        <label>待分词片段
          <input type="text" value={text} maxLength={100} autoCapitalize="off" spellCheck={false} onChange={e => setText(e.target.value)} />
        </label>
        {text !== selected.text && <p className="bpe-muted">当前使用「{selected.name}」的合并规则。</p>}
      </div>
      {text
        ? <EncodingSteps key={JSON.stringify([preset, text])} frames={frames} rules={selected.rules} />
        : <p className="bpe-note" role="status">输入一个片段以开始分词。</p>}
    </DemoCard>
  );
}

/** Drop-in article demo; the two modules can also be imported separately. */
export default function BpeDemo() {
  return <div className="bpe-stack"><BpeTrainingDemo /><BpePlayground /></div>;
}
