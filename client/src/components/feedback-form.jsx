import { useState } from 'react';
import { Check, Star } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';

export const HIGHLIGHT_TAGS = [
  'Smooth Check-In',
  'Great Venue',
  'Engaging Content',
  'Well Organized',
  'Would Attend Again',
];

const RATING_LABELS = {
  1: 'Needs work',
  2: 'Fair',
  3: 'Good',
  4: 'Great',
  5: 'Outstanding',
};

export function StarRatingDisplay({ rating = 0, size = 'sm', className = '' }) {
  const starSize = size === 'lg' ? 'size-5' : size === 'md' ? 'size-4' : 'size-3.5';
  return (
    <span className={cn('inline-flex items-center gap-0.5', className)} aria-label={`${rating} out of 5 stars`}>
      {[1, 2, 3, 4, 5].map((value) => {
        const active = value <= Math.round(rating);
        return (
          <Star
            key={value}
            className={cn(starSize, active ? 'fill-apricot text-apricot' : 'fill-transparent text-border')}
            aria-hidden
          />
        );
      })}
    </span>
  );
}

export function FeedbackComposer({
  initialFeedback = null,
  requireIdentity = false,
  defaultTicketCode = '',
  defaultEmail = '',
  submitting = false,
  error = '',
  onSubmit,
  onCancel,
}) {
  const [rating, setRating] = useState(initialFeedback?.rating ?? 0);
  const [hoverRating, setHoverRating] = useState(0);
  const [tags, setTags] = useState(() => initialFeedback?.tags ?? []);
  const [comment, setComment] = useState(initialFeedback?.comment ?? '');
  const [ticketCode, setTicketCode] = useState(defaultTicketCode);
  const [email, setEmail] = useState(defaultEmail);
  const [localError, setLocalError] = useState('');

  const displayRating = hoverRating || rating;
  const isUpdate = Boolean(initialFeedback);

  function toggleTag(tag) {
    setTags((prev) => (prev.includes(tag) ? prev.filter((item) => item !== tag) : [...prev, tag]));
  }

  function handleSubmit(event) {
    event.preventDefault();
    setLocalError('');
    if (rating < 1 || rating > 5) {
      setLocalError('Pick a star rating from 1 to 5 first.');
      return;
    }
    if (requireIdentity && !ticketCode.trim() && !email.trim()) {
      setLocalError('Enter your ticket code or registered email so we can verify your RSVP.');
      return;
    }
    onSubmit?.({
      rating,
      tags,
      comment: comment.trim(),
      ...(requireIdentity
        ? {
            ticketCode: ticketCode.trim().toUpperCase(),
            email: email.trim().toLowerCase(),
          }
        : {}),
    });
  }

  const shownError = localError || error;

  return (
    <form onSubmit={handleSubmit} className="grid gap-4">
      {requireIdentity && (
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="grid gap-1.5">
            <Label htmlFor="fb-ticket-code" className="text-xs">
              Ticket code
            </Label>
            <Input
              id="fb-ticket-code"
              value={ticketCode}
              onChange={(e) => setTicketCode(e.target.value.toUpperCase())}
              placeholder="EVT-XXXXXXXX"
              className="font-mono text-xs tracking-wider"
            />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="fb-email" className="text-xs">
              Or registered email
            </Label>
            <Input
              id="fb-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className="text-xs"
            />
          </div>
        </div>
      )}

      {/* Interactive 1–5 Star Selector */}
      <div className="grid gap-1.5">
        <div className="flex items-center justify-between gap-2">
          <Label className="text-xs">Overall rating</Label>
          <span className="num text-xs font-medium text-apricot">
            {displayRating ? `${displayRating}/5 · ${RATING_LABELS[displayRating]}` : 'Select a rating'}
          </span>
        </div>
        <div
          role="radiogroup"
          aria-label="Event star rating"
          className="inline-flex items-center gap-1"
          onMouseLeave={() => setHoverRating(0)}
        >
          {[1, 2, 3, 4, 5].map((value) => {
            const active = value <= displayRating;
            return (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={rating === value}
                aria-label={`${value} star${value === 1 ? '' : 's'}`}
                onMouseEnter={() => setHoverRating(value)}
                onClick={() => {
                  setRating(value);
                  setLocalError('');
                }}
                className="rounded-md p-1 transition-transform duration-150 hover:scale-110 focus-visible:outline-2 focus-visible:outline-ring"
              >
                <Star
                  className={cn(
                    'size-6 transition-colors duration-150',
                    active ? 'fill-apricot text-apricot' : 'fill-transparent text-muted-foreground/45 hover:text-apricot/70',
                  )}
                />
              </button>
            );
          })}
        </div>
      </div>

      {/* Optional 1-Tap Highlight Pills */}
      <div className="grid gap-1.5">
        <Label className="text-xs text-muted-foreground">What stood out? (optional)</Label>
        <div className="flex flex-wrap gap-1.5">
          {HIGHLIGHT_TAGS.map((tag) => {
            const active = tags.includes(tag);
            return (
              <button
                key={tag}
                type="button"
                aria-pressed={active}
                onClick={() => toggleTag(tag)}
                className={cn(
                  'inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs transition-colors',
                  active
                    ? 'border-cobalt/40 bg-cobalt/10 font-medium text-cobalt'
                    : 'border-border bg-card text-muted-foreground hover:border-rule-strong hover:text-foreground',
                )}
              >
                {active && <Check className="size-3" />}
                {tag}
              </button>
            );
          })}
        </div>
      </div>

      {/* Optional Comment */}
      <div className="grid gap-1.5">
        <div className="flex items-center justify-between text-xs">
          <Label htmlFor="fb-comment" className="text-xs text-muted-foreground">
            Short note for the organizers (optional)
          </Label>
          <span className={cn('num text-[11px]', comment.length > 560 ? 'text-apricot' : 'text-muted-foreground')}>
            {comment.length}/600
          </span>
        </div>
        <Textarea
          id="fb-comment"
          rows={3}
          maxLength={600}
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          placeholder="What worked well, or what could be even better next time?"
          className="text-sm"
        />
      </div>

      {shownError && (
        <p className="rounded-lg border border-destructive/30 bg-destructive/8 px-3 py-2 text-xs text-destructive" role="alert">
          {shownError}
        </p>
      )}

      <div className="flex flex-wrap items-center justify-end gap-2">
        {onCancel && (
          <Button type="button" variant="ghost" size="sm" onClick={onCancel} disabled={submitting}>
            Cancel
          </Button>
        )}
        <Button type="submit" size="sm" disabled={submitting}>
          {submitting ? 'Saving…' : isUpdate ? 'Update Feedback' : 'Submit Feedback'}
        </Button>
      </div>
    </form>
  );
}
