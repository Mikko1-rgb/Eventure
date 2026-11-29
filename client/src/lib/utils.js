import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

// shadcn components take a `className` prop and merge it with their own
// classes through cn(), so the last class wins instead of both applying.
export function cn(...inputs) {
  return twMerge(clsx(inputs));
}
