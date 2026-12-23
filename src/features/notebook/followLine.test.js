import { describe, it, expect } from 'vitest';
import { parse, followLine } from './model.js';

// 2.0.1 - a line left open while another device edited the note was written
// back by position, over whichever line had come to stand there.
const at = (text, focus, source, draft = source) => followLine(parse(text), focus, source, draft);

describe('followLine', () => {
  it('nothing to do while the line stands where it was, or was just saved', () => {
    expect(at('a\nb', 1, 'b')).toBeNull();
    expect(at('a\nb', 1, 'b', 'b typed')).toBeNull();
    expect(at('a\nb typed', 1, 'b', 'b typed')).toBeNull();
  });
  it('follows a line that moved, typed text included', () => {
    expect(at('new\na\nb', 1, 'b')).toEqual({ focus: 2, action: 'keep' });
    expect(at('b', 1, 'b', 'b typed')).toEqual({ focus: 0, action: 'keep' });
  });
  it('an untouched line that was changed elsewhere shows the new text', () => {
    expect(at('new\na\nb done', 1, 'b')).toEqual({ focus: 1, action: 'reload' });
    expect(at('a', 1, 'b')).toEqual({ focus: -1, action: 'reload' });
  });
  it('typed text whose line is gone becomes a line of its own', () => {
    expect(at('a\nb done', 1, 'b', 'b typed')).toEqual({ focus: 2, action: 'insert' });
    expect(at('a', 3, 'b', 'b typed')).toEqual({ focus: 1, action: 'insert' });
  });
});
