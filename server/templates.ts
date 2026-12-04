import type {VideoSettings} from '../src/types/studio';

export interface StarterTemplate {
  id: string;
  name: string;
  description: string;
  settings: VideoSettings;
  code: string;
}

export const STARTER_TEMPLATES: StarterTemplate[] = [
  {
    id: 'kinetic-launch',
    name: 'إطلاق منتج — تايبوجرافي حركي',
    description: 'موشن جرافيك 16:9 احترافي بتأثيرات Spring وInterpolate ومؤشرات رقمية.',
    settings: {
      resolutionMode: 'code',
      width: 1920,
      height: 1080,
      fpsMode: 'code',
      fps: 30,
      durationMode: 'code',
      durationInSeconds: 5,
      quality: 'balanced',
      outputFormat: 'mp4',
      rangeMode: 'full',
      startFrame: 0,
      endFrame: 149,
    },
    code: `import React from 'react';
import {
  AbsoluteFill,
  Sequence,
  interpolate,
  spring,
  useCurrentFrame,
  useVideoConfig,
} from 'remotion';

export const compositionConfig = {
  id: 'ProductLaunchMotion',
  durationInSeconds: 5,
  fps: 30,
  width: 1920,
  height: 1080,
};

const FeatureBar: React.FC<{label: string; value: string; delay: number}> = ({
  label,
  value,
  delay,
}) => {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();

  const progress = spring({
    frame: frame - delay,
    fps,
    config: {damping: 16, stiffness: 130},
  });

  const translateY = interpolate(progress, [0, 1], [36, 0]);
  const opacity = interpolate(progress, [0, 1], [0, 1]);

  return (
    <div
      style={{
        opacity,
        transform: \`translateY(\${translateY}px)\`,
        background: 'rgba(255, 255, 255, 0.04)',
        border: '1px solid rgba(255, 255, 255, 0.1)',
        borderRadius: 14,
        padding: '22px 28px',
        minWidth: 260,
        display: 'flex',
        flexDirection: 'column',
        gap: 8,
      }}
    >
      <span style={{fontSize: 18, color: '#94A3B8', fontWeight: 500}}>{label}</span>
      <span
        style={{
          fontSize: 42,
          fontWeight: 700,
          color: '#F8FAFC',
          fontVariantNumeric: 'tabular-nums',
        }}
      >
        {value}
      </span>
    </div>
  );
};

const ProductLaunchMotion: React.FC = () => {
  const frame = useCurrentFrame();
  const {fps, durationInFrames} = useVideoConfig();

  const titleEnter = spring({
    frame,
    fps,
    config: {damping: 14, stiffness: 110},
  });

  const subtitleEnter = spring({
    frame: frame - 12,
    fps,
    config: {damping: 16, stiffness: 120},
  });

  const lineWidth = interpolate(frame, [8, 42], [0, 420], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  const fadeOut = interpolate(
    frame,
    [durationInFrames - 18, durationInFrames],
    [1, 0],
    {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'},
  );

  const bgShift = interpolate(frame, [0, durationInFrames], [0, 45]);

  return (
    <AbsoluteFill
      style={{
        backgroundColor: '#090D16',
        fontFamily: 'system-ui, -apple-system, sans-serif',
        color: '#F8FAFC',
        opacity: fadeOut,
        overflow: 'hidden',
      }}
    >
      {/* Ambient architectural grid */}
      <div
        style={{
          position: 'absolute',
          inset: 0,
          backgroundImage:
            'linear-gradient(rgba(99,102,241,0.08) 1px, transparent 1px), linear-gradient(90deg, rgba(99,102,241,0.08) 1px, transparent 1px)',
          backgroundSize: '72px 72px',
          transform: \`translateY(\${-bgShift}px)\`,
        }}
      />

      {/* Subtle directional glow */}
      <div
        style={{
          position: 'absolute',
          width: 900,
          height: 900,
          borderRadius: '50%',
          background:
            'radial-gradient(circle, rgba(99,102,241,0.22) 0%, rgba(15,23,42,0) 70%)',
          top: -260,
          right: -140,
        }}
      />

      <AbsoluteFill
        style={{
          justifyContent: 'center',
          alignItems: 'center',
          padding: 96,
          direction: 'rtl',
        }}
      >
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            textAlign: 'center',
            gap: 24,
            maxWidth: 1280,
          }}
        >
          <div
            style={{
              opacity: titleEnter,
              transform: \`translateY(\${interpolate(titleEnter, [0, 1], [48, 0])}px)\`,
              fontSize: 88,
              fontWeight: 800,
              lineHeight: 1.12,
              letterSpacing: '-0.02em',
            }}
          >
            حوّل الأكواد إلى{' '}
            <span style={{color: '#818CF8'}}>موشن جرافيك</span>
          </div>

          <div
            style={{
              width: lineWidth,
              height: 4,
              borderRadius: 99,
              background: 'linear-gradient(90deg, #6366F1, #38BDF8)',
            }}
          />

          <div
            style={{
              opacity: subtitleEnter,
              transform: \`translateY(\${interpolate(subtitleEnter, [0, 1], [28, 0])}px)\`,
              fontSize: 32,
              color: '#94A3B8',
              maxWidth: 880,
              lineHeight: 1.5,
            }}
          >
            تصميم برمجي دقيق بمعدل إطارات ثابت وتصدير مباشر بجودة MP4 عالية
          </div>

          <Sequence from={25} layout="none">
            <div
              style={{
                display: 'flex',
                gap: 28,
                marginTop: 32,
              }}
            >
              <FeatureBar label="الدقة القياسية" value="1080p" delay={0} />
              <FeatureBar label="معدل الإطارات" value="30 FPS" delay={8} />
              <FeatureBar label="المحرك" value="Remotion" delay={16} />
            </div>
          </Sequence>
        </div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
};

export default ProductLaunchMotion;
`,
  },
  {
    id: 'vertical-reel',
    name: 'ريلز عمودي — بطاقة بيانات (9:16)',
    description: 'قالب عمودي 1080×1920 مناسب لمقاطع Shorts وReels مع شريط تقدم متحرك.',
    settings: {
      resolutionMode: 'code',
      width: 1080,
      height: 1920,
      fpsMode: 'code',
      fps: 30,
      durationMode: 'code',
      durationInSeconds: 4,
      quality: 'balanced',
      outputFormat: 'mp4',
      rangeMode: 'full',
      startFrame: 0,
      endFrame: 119,
    },
    code: `import React from 'react';
import {
  AbsoluteFill,
  interpolate,
  spring,
  useCurrentFrame,
  useVideoConfig,
} from 'remotion';

export const compositionConfig = {
  id: 'VerticalDataReel',
  durationInSeconds: 4,
  fps: 30,
  width: 1080,
  height: 1920,
};

const VerticalDataReel: React.FC = () => {
  const frame = useCurrentFrame();
  const {fps, durationInFrames} = useVideoConfig();

  const cardSpring = spring({
    frame,
    fps,
    config: {damping: 15, stiffness: 120},
  });

  const counterValue = Math.round(
    interpolate(frame, [10, 80], [0, 240], {
      extrapolateLeft: 'clamp',
      extrapolateRight: 'clamp',
    }),
  );

  const barProgress = interpolate(frame, [15, 90], [0, 86], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  const exitOpacity = interpolate(
    frame,
    [durationInFrames - 15, durationInFrames],
    [1, 0],
    {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'},
  );

  return (
    <AbsoluteFill
      style={{
        backgroundColor: '#0A0F1A',
        color: '#F8FAFC',
        fontFamily: 'system-ui, sans-serif',
        justifyContent: 'center',
        alignItems: 'center',
        padding: 72,
        direction: 'rtl',
        opacity: exitOpacity,
      }}
    >
      <div
        style={{
          width: '100%',
          backgroundColor: '#111827',
          border: '1px solid rgba(148,163,184,0.2)',
          borderRadius: 32,
          padding: 64,
          transform: \`scale(\${interpolate(cardSpring, [0, 1], [0.9, 1])})\`,
          opacity: cardSpring,
          display: 'flex',
          flexDirection: 'column',
          gap: 36,
        }}
      >
        <div style={{fontSize: 30, color: '#38BDF8', fontWeight: 600}}>
          تقرير الأداء الشهري
        </div>
        <div
          style={{
            fontSize: 132,
            fontWeight: 800,
            fontVariantNumeric: 'tabular-nums',
            lineHeight: 1,
          }}
        >
          +{counterValue}%
        </div>
        <div style={{fontSize: 34, color: '#CBD5E1', lineHeight: 1.5}}>
          نمو سرعة إنتاج الفيديوهات البرمجية عبر قوالب React التفاعلية
        </div>
        <div
          style={{
            height: 20,
            borderRadius: 99,
            backgroundColor: '#1E293B',
            overflow: 'hidden',
          }}
        >
          <div
            style={{
              width: \`\${barProgress}%\`,
              height: '100%',
              background: 'linear-gradient(90deg, #38BDF8, #6366F1)',
              borderRadius: 99,
            }}
          />
        </div>
      </div>
    </AbsoluteFill>
  );
};

export default VerticalDataReel;
`,
  },
  {
    id: 'square-shapes',
    name: 'أشكال هندسية متحركة (1:1)',
    description: 'مربع 1080×1080 يستخدم مكتبة @remotion/shapes وحركات متزامنة.',
    settings: {
      resolutionMode: 'code',
      width: 1080,
      height: 1080,
      fpsMode: 'code',
      fps: 30,
      durationMode: 'code',
      durationInSeconds: 4,
      quality: 'balanced',
      outputFormat: 'mp4',
      rangeMode: 'full',
      startFrame: 0,
      endFrame: 119,
    },
    code: `import React from 'react';
import {
  AbsoluteFill,
  interpolate,
  spring,
  useCurrentFrame,
  useVideoConfig,
} from 'remotion';
import {Circle, Triangle} from '@remotion/shapes';

export const compositionConfig = {
  id: 'GeometricPulse',
  durationInSeconds: 4,
  fps: 30,
  width: 1080,
  height: 1080,
};

const GeometricPulse: React.FC = () => {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();

  const pop = spring({
    frame,
    fps,
    config: {damping: 12, stiffness: 100},
  });

  const rotation = interpolate(frame, [0, 120], [0, 180]);

  return (
    <AbsoluteFill
      style={{
        backgroundColor: '#0F172A',
        justifyContent: 'center',
        alignItems: 'center',
        fontFamily: 'system-ui, sans-serif',
      }}
    >
      <div
        style={{
          position: 'relative',
          display: 'flex',
          justifyContent: 'center',
          alignItems: 'center',
          transform: \`scale(\${pop})\`,
        }}
      >
        <div style={{transform: \`rotate(\${rotation}deg)\`}}>
          <Triangle length={380} direction="up" fill="#6366F1" />
        </div>
        <div style={{position: 'absolute', opacity: 0.9}}>
          <Circle radius={105} fill="#38BDF8" />
        </div>
      </div>
      <div
        style={{
          position: 'absolute',
          bottom: 90,
          color: '#F8FAFC',
          fontSize: 44,
          fontWeight: 700,
        }}
      >
        MotionForge Studio
      </div>
    </AbsoluteFill>
  );
};

export default GeometricPulse;
`,
  },
];
