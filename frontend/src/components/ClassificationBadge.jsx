import React from 'react';
import { BookOpen, Sparkles, Star, Check, HelpCircle, X, ArrowRight } from 'lucide-react';
import { CLASSIFICATION_META } from '../utils';

export default function ClassificationBadge({ type, size = 'md', showTooltip = false, className = '' }) {
  const meta = CLASSIFICATION_META[type] || CLASSIFICATION_META.good;
  const dims =
    size === 'xs'
      ? 'w-4 h-4 text-[9px]'
      : size === 'sm'
      ? 'w-5 h-5 text-[10px]'
      : size === 'lg'
      ? 'w-8 h-8 text-[13px]'
      : 'w-6 h-6 text-[11px]';

  const iconSize = size === 'xs' ? 9 : size === 'sm' ? 11 : size === 'lg' ? 16 : 13;

  const renderGlyph = () => {
    switch (type) {
      case 'brilliant':
        return <span className="font-display font-extrabold leading-none tracking-tighter">!!</span>;
      case 'great':
        return <span className="font-display font-extrabold leading-none">!</span>;
      case 'best':
        return <Star size={iconSize} fill="currentColor" strokeWidth={1.8} />;
      case 'excellent':
        return <Check size={iconSize} strokeWidth={3} />;
      case 'good':
        return <Check size={iconSize} strokeWidth={2.4} />;
      case 'book':
        return <BookOpen size={iconSize - 1} strokeWidth={2.4} />;
      case 'forced':
        return <ArrowRight size={iconSize} strokeWidth={2.6} />;
      case 'inaccuracy':
        return <span className="font-display font-extrabold leading-none tracking-tighter">?!</span>;
      case 'mistake':
        return <span className="font-display font-extrabold leading-none">?</span>;
      case 'miss':
        return <X size={iconSize} strokeWidth={3} />;
      case 'blunder':
        return <span className="font-display font-extrabold leading-none tracking-tighter">??</span>;
      default:
        return <Sparkles size={iconSize - 1} />;
    }
  };

  return (
    <span
      title={showTooltip ? meta.label : undefined}
      style={{ backgroundColor: meta.color }}
      className={`inline-flex shrink-0 items-center justify-center rounded-full text-white shadow-md ring-1 ring-black/25 ${dims} ${className}`}
    >
      {renderGlyph()}
    </span>
  );
}
