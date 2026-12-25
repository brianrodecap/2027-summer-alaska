import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import { alpha, type Theme } from '@mui/material/styles';
import Typography from '@mui/material/Typography';
import { type PointerEvent, useRef, useState } from 'react';

import type { AttentionItem, AttentionKind } from '../../model/attention';
import { dragOffset, REVEAL_PX, snapsOpen } from '../../model/swipe';
import { clampLines } from '../shared/clampLines';
import { materialIcon, renderMaterialIcon } from '../shared/materialIcon';
import { severityColor } from './alertColor';

const CloseIcon = materialIcon('close');

const ICON: Record<AttentionKind, string> = {
  alert: 'warning',
  warning: 'warning',
  decision: 'call_merge',
  todo: 'schedule',
};

// How far a finger moves sideways before the row follows it, in px.
const DRAG_FROM_PX = 8;

// The row's own color: a weather alert's by its severity, a warning the gold of an
// alternate plan, a choice of plans the primary; a booking to make has none.
function tint(item: AttentionItem, theme: Theme): string | null {
  switch (item.kind) {
    case 'alert':
      return severityColor(item.severity ?? 'Unknown', theme.palette);
    case 'warning':
      return theme.palette.error.main;
    case 'decision':
      return theme.palette.primary.main;
    case 'todo':
      return null;
  }
}

// One thing that can bite. Dragging it left, or tapping it, shows a Dismiss button
// beside it; the button is also reached by keyboard. An open row shows all of its
// text, narrowed to make room for the button so none of it leaves the screen.
export function AttentionRow({
  item,
  open,
  onOpenChange,
  onDismiss,
}: {
  item: AttentionItem;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDismiss: () => void;
}) {
  // Where the finger has dragged the row to; null while it rests.
  const [drag, setDrag] = useState<number | null>(null);
  const start = useRef<{ x: number; y: number; moving: boolean } | null>(null);
  const shift = drag ?? (open ? -REVEAL_PX : 0);

  const onPointerDown = (e: PointerEvent) => {
    // The main button or a finger only: a right-click is not a tap.
    if (!e.isPrimary || e.button !== 0) return;
    start.current = { x: e.clientX, y: e.clientY, moving: false };
  };
  const onPointerMove = (e: PointerEvent) => {
    const from = start.current;
    if (!from) return;
    // A press let go off the row isn't a drag still going.
    if (e.buttons === 0) {
      start.current = null;
      return;
    }
    const dx = e.clientX - from.x;
    if (!from.moving) {
      if (Math.abs(dx) < DRAG_FROM_PX || Math.abs(dx) < 2 * Math.abs(e.clientY - from.y)) return;
      from.moving = true;
      e.currentTarget.setPointerCapture(e.pointerId);
    }
    setDrag(dragOffset(open, dx));
  };
  const onPointerEnd = (e: PointerEvent) => {
    const from = start.current;
    start.current = null;
    if (!from) return;
    if (from.moving) onOpenChange(snapsOpen(shift));
    else if (e.type === 'pointerup') onOpenChange(!open);
    setDrag(null);
  };

  return (
    <Box
      data-no-day-swipe
      data-testid={`attention-${item.key}`}
      sx={{ position: 'relative', overflow: 'hidden', borderRadius: 1 }}
    >
      <ButtonBase
        aria-label={`Dismiss ${item.title}`}
        onClick={onDismiss}
        onFocus={() => onOpenChange(true)}
        onBlur={() => onOpenChange(false)}
        sx={{
          position: 'absolute',
          inset: '0 0 0 auto',
          width: REVEAL_PX,
          flexDirection: 'column',
          // At the top, in view however long the row's text runs.
          justifyContent: 'flex-start',
          pt: 1.5,
          gap: 0.25,
          // Seen only once the row has moved; still there for the keyboard.
          opacity: shift === 0 ? 0 : 1,
          transition: (theme) => theme.transitions.create('opacity'),
          bgcolor: 'text.primary',
          color: 'background.default',
          typography: 'caption',
          fontWeight: 700,
        }}
      >
        <CloseIcon fontSize="small" />
        Dismiss
      </ButtonBase>
      <Box
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerEnd}
        onPointerCancel={onPointerEnd}
        tabIndex={0}
        aria-expanded={open}
        onKeyDown={(e) => {
          if (e.key !== 'Enter' && e.key !== ' ') return;
          e.preventDefault();
          onOpenChange(!open);
        }}
        sx={(theme) => {
          const color = tint(item, theme);
          return {
            position: 'relative',
            display: 'flex',
            gap: 1.25,
            alignItems: 'flex-start',
            px: 1.5,
            py: 1.1,
            borderRadius: 1,
            touchAction: 'pan-y',
            cursor: 'pointer',
            userSelect: drag === null ? 'auto' : 'none',
            // An open row stays narrowed while dragged, so its text doesn't rewrap under
            // the finger, and slides from there.
            transform: `translateX(${shift + (open ? REVEAL_PX : 0)}px)`,
            mr: open ? `${REVEAL_PX}px` : 0,
            transition: drag === null ? theme.transitions.create(['transform', 'margin']) : 'none',
            '@media (prefers-reduced-motion: reduce)': { transition: 'none' },
            ...(color
              ? {
                  // Opaque, so the button behind it doesn't show through the tint.
                  bgcolor: 'background.paper',
                  backgroundImage: `linear-gradient(${alpha(color, 0.16)}, ${alpha(color, 0.16)})`,
                  color: 'text.primary',
                  ...(item.kind === 'alert' && { borderLeft: 4, borderColor: color }),
                }
              : { bgcolor: 'background.paper', border: 1, borderColor: 'divider' }),
          };
        }}
      >
        <Box
          sx={(theme) => ({ color: tint(item, theme) ?? 'primary.main', display: 'flex', mt: 0.1 })}
        >
          {renderMaterialIcon(ICON[item.kind], { fontSize: 'small' })}
        </Box>
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Typography
            variant="body2"
            sx={{
              fontWeight: 700,
              ...(!open && clampLines(3)),
            }}
          >
            {item.title}
          </Typography>
          {item.detail && (
            <Typography variant="caption" color="text.secondary" component="div">
              {item.detail}
            </Typography>
          )}
          {open && item.more && (
            <Typography variant="caption" component="div" sx={{ mt: 0.5, whiteSpace: 'pre-line' }}>
              {item.more}
            </Typography>
          )}
        </Box>
        {item.time && (
          <Typography variant="caption" sx={{ fontWeight: 700, whiteSpace: 'nowrap' }}>
            {item.time}
          </Typography>
        )}
      </Box>
    </Box>
  );
}
