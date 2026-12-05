import type { ReactNode } from 'react';
import type { RobotMood } from '@/components/card-agent/Robot';
import { traitsFor, type AgentTraits } from '@/components/card-agent/avatars/traits';

/**
 * One card agent's character (owner taste pass): its own head, eyes, mouth, ears or antennae and
 * accessory (`traits.ts`), in the agent family's colour. The body is the family colour, the face
 * plate is the raised surface and the features use the ink token, so it reads in light and dark.
 * The class names are the robot's (`ca-robot-*`), so the idle blink, the antenna bob and the
 * working bounce in `card-agent.css` still play, and stop under reduced motion.
 */
const FEATURE = 'var(--robot-ink)';
const BODY = 'var(--robot)';
const FACE = 'var(--robot-face)';

function Head({ t }: { t: AgentTraits }): ReactNode {
  switch (t.head) {
    case 1:
      return (
        <>
          <circle cx="32" cy="31" r="18" fill={BODY} />
          <circle cx="32" cy="31" r="12.5" fill={FACE} />
        </>
      );
    case 2:
      return (
        <>
          <path d="M32 13 L49 22 L49 40 L32 49 L15 40 L15 22 Z" fill={BODY} stroke={BODY} strokeWidth="4" strokeLinejoin="round" />
          <path d="M32 20 L43 25.5 L43 37 L32 42.5 L21 37 L21 25.5 Z" fill={FACE} stroke={FACE} strokeWidth="3" strokeLinejoin="round" />
        </>
      );
    case 3:
      return (
        <>
          <rect x="16" y="12" width="32" height="37" rx="16" fill={BODY} />
          <rect x="21" y="20" width="22" height="22" rx="11" fill={FACE} />
        </>
      );
    case 4:
      return (
        <>
          <ellipse cx="32" cy="31" rx="22" ry="15.5" fill={BODY} />
          <ellipse cx="32" cy="31" rx="16" ry="10" fill={FACE} />
        </>
      );
    case 5:
      return (
        <>
          <path d="M12 19 Q12 14 17 14 H47 Q52 14 52 19 V35 Q52 45 32 49 Q12 45 12 35 Z" fill={BODY} />
          <path d="M18 21 Q18 19 20 19 H44 Q46 19 46 21 V34 Q46 40 32 43 Q18 40 18 34 Z" fill={FACE} />
        </>
      );
    default:
      return (
        <>
          <rect x="11" y="14" width="42" height="32" rx="10" fill={BODY} />
          <rect x="16" y="19" width="32" height="22" rx="7" fill={FACE} />
        </>
      );
  }
}

function Eyes({ t, mood }: { t: AgentTraits; mood: RobotMood }): ReactNode {
  if (mood === 'done') {
    return (
      <>
        <path d="M23 30 q3 -4 6 0" stroke={FEATURE} strokeWidth="2.4" fill="none" strokeLinecap="round" />
        <path d="M35 30 q3 -4 6 0" stroke={FEATURE} strokeWidth="2.4" fill="none" strokeLinecap="round" />
      </>
    );
  }
  switch (t.eyes) {
    case 1:
      return (
        <>
          <rect className="ca-robot-eye" x="21" y="26" width="22" height="6" rx="3" fill={FEATURE} />
          <rect x="24" y="27.5" width="4" height="1.6" rx=".8" fill={FACE} opacity=".7" />
        </>
      );
    case 2:
      return (
        <>
          <rect className="ca-robot-eye" x="24" y="25" width="4.5" height="9" rx="2.25" fill={FEATURE} />
          <rect className="ca-robot-eye" x="35.5" y="25" width="4.5" height="9" rx="2.25" fill={FEATURE} />
        </>
      );
    case 3:
      return (
        <>
          <circle cx="26" cy="29" r="4.6" fill="none" stroke={BODY} strokeWidth="1.8" />
          <circle cx="38" cy="29" r="4.6" fill="none" stroke={BODY} strokeWidth="1.8" />
          <path d="M30.6 29 h2.8" stroke={BODY} strokeWidth="1.8" />
          <circle className="ca-robot-eye" cx="26" cy="29.4" r="1.9" fill={FEATURE} />
          <circle className="ca-robot-eye" cx="38" cy="29.4" r="1.9" fill={FEATURE} />
        </>
      );
    case 4:
      return (
        <>
          <circle cx="32" cy="29" r="5.6" fill="none" stroke={BODY} strokeWidth="2" />
          <circle className="ca-robot-eye" cx="32" cy="29" r="2.6" fill={FEATURE} />
        </>
      );
    case 5:
      return (
        <>
          <path className="ca-robot-eye" d="M23 29.5 q3 2.6 6 0" stroke={FEATURE} strokeWidth="2.4" fill="none" strokeLinecap="round" />
          <path className="ca-robot-eye" d="M35 29.5 q3 2.6 6 0" stroke={FEATURE} strokeWidth="2.4" fill="none" strokeLinecap="round" />
        </>
      );
    default:
      return (
        <>
          <circle className="ca-robot-eye" cx="26" cy="29" r="3.2" fill={FEATURE} />
          <circle className="ca-robot-eye" cx="38" cy="29" r="3.2" fill={FEATURE} />
        </>
      );
  }
}

function Mouth({ t, mood }: { t: AgentTraits; mood: RobotMood }): ReactNode {
  if (mood === 'blocked') return <path d="M28 37 h8" stroke={FEATURE} strokeWidth="2" strokeLinecap="round" />;
  switch (t.mouth) {
    case 1:
      return (
        <>
          <rect x="26.5" y="35" width="11" height="4" rx="1.2" fill="none" stroke={FEATURE} strokeWidth="1.5" />
          <path d="M30.2 35 v4 M33.8 35 v4" stroke={FEATURE} strokeWidth="1.2" />
        </>
      );
    case 2:
      return <circle cx="32" cy="37" r="1.9" fill={FEATURE} />;
    case 3:
      return (
        <>
          <rect x="27.5" y="35.5" width="9" height="3.4" rx="1.4" fill={FEATURE} />
          <path d="M32 35.5 v3.4" stroke={FACE} strokeWidth="1" />
        </>
      );
    case 4:
      return <path d="M28 37.5 q5 1.4 8.5 -2" stroke={FEATURE} strokeWidth="2" fill="none" strokeLinecap="round" />;
    default:
      return <path d="M28 36 q4 3 8 0" stroke={FEATURE} strokeWidth="2" fill="none" strokeLinecap="round" />;
  }
}

function Top({ t }: { t: AgentTraits }): ReactNode {
  switch (t.top) {
    case 1:
      return (
        <g className="ca-robot-antenna">
          <path d="M26 15 L22 6 M38 15 L42 6" stroke={BODY} strokeWidth="2.4" strokeLinecap="round" />
          <circle className="ca-robot-bulb" cx="22" cy="5.5" r="2.8" fill={BODY} />
          <circle className="ca-robot-bulb" cx="42" cy="5.5" r="2.8" fill={BODY} />
        </g>
      );
    case 2:
      return (
        <>
          <circle cx="9" cy="31" r="4.5" fill={BODY} />
          <circle cx="55" cy="31" r="4.5" fill={BODY} />
          <circle cx="9" cy="31" r="1.8" fill={FACE} />
          <circle cx="55" cy="31" r="1.8" fill={FACE} />
        </>
      );
    case 3:
      return (
        <>
          <path d="M16 20 L19 6 L28 15 Z" fill={BODY} stroke={BODY} strokeWidth="2" strokeLinejoin="round" />
          <path d="M48 20 L45 6 L36 15 Z" fill={BODY} stroke={BODY} strokeWidth="2" strokeLinejoin="round" />
        </>
      );
    case 4:
      return (
        <>
          <path d="M12 30 Q12 7 32 7 Q52 7 52 30" fill="none" stroke={FEATURE} strokeWidth="2.6" strokeLinecap="round" />
          <rect x="6" y="25" width="7" height="12" rx="3" fill={FEATURE} />
          <rect x="51" y="25" width="7" height="12" rx="3" fill={FEATURE} />
        </>
      );
    case 5:
      return (
        <g className="ca-robot-antenna">
          <path d="M32 14 V8" stroke={BODY} strokeWidth="2.4" strokeLinecap="round" />
          <path d="M32 9 Q38 3 44 6 Q39 11 32 9 Z" fill={BODY} />
          <path d="M32 10 Q27 5 22 8 Q27 12 32 10 Z" fill={BODY} opacity=".75" />
        </g>
      );
    default:
      return (
        <g className="ca-robot-antenna">
          <line x1="32" y1="5" x2="32" y2="14" stroke={BODY} strokeWidth="2.5" strokeLinecap="round" />
          <circle className="ca-robot-bulb" cx="32" cy="5" r="3.5" fill={BODY} />
        </g>
      );
  }
}

function Accessory({ t }: { t: AgentTraits }): ReactNode {
  const torso = <rect x="21" y="49" width="22" height="11" rx="5" fill={BODY} opacity="0.85" />;
  switch (t.accessory) {
    case 1:
      return (
        <>
          {torso}
          <path d="M26 49 L32 52 L26 55 Z M38 49 L32 52 L38 55 Z" fill={FEATURE} />
          <circle cx="32" cy="52" r="1.4" fill={FEATURE} />
        </>
      );
    case 2:
      return (
        <>
          {torso}
          <circle cx="37" cy="54.5" r="3" fill={FACE} />
          <path d="M35.6 54.6 l1 1 l2 -2" stroke={FEATURE} strokeWidth="1.2" fill="none" strokeLinecap="round" />
        </>
      );
    case 3:
      return (
        <>
          {torso}
          <path d="M30.5 49 h3 l1 2 l-2.5 8 l-2.5 -8 Z" fill={FEATURE} />
        </>
      );
    case 4:
      return (
        <>
          {torso}
          <path d="M20 49.5 Q32 54 44 49.5 L44 52.5 Q32 57 20 52.5 Z" fill={FEATURE} opacity=".85" />
          <rect x="37" y="52" width="4" height="7" rx="1.5" fill={FEATURE} opacity=".85" />
        </>
      );
    default:
      return torso;
  }
}

export function AgentAvatarShapes({ agentId, mood }: { agentId: string; mood: RobotMood }) {
  const t = traitsFor(agentId);
  return (
    <>
      <Top t={t} />
      <g className="ca-robot-body">
        <Accessory t={t} />
        <Head t={t} />
        <g className="ca-robot-eyes">
          <Eyes t={t} mood={mood} />
        </g>
        <Mouth t={t} mood={mood} />
      </g>
    </>
  );
}
