function samePlace(left, right) {
  if (!left || !right) return false;
  return left.manual === right.manual &&
    left.edition === right.edition &&
    left.key === right.key &&
    Math.abs(left.offset - right.offset) < 2;
}

export class ReadingTrail {
  constructor(limit = 60) {
    this.limit = limit;
    this.past = [];
    this.future = [];
  }

  remember(stack, place) {
    if (!place || samePlace(stack.at(-1), place)) return;
    stack.push({ ...place });
    if (stack.length > this.limit) stack.shift();
  }

  depart(source, destination) {
    if (samePlace(source, destination)) return;
    this.remember(this.past, source);
    this.future.length = 0;
  }

  target(direction) {
    const stack = direction === 'back' ? this.past : this.future;
    const last = stack.at(-1);
    return last ? { ...last } : null;
  }

  arrive(direction, source, expected) {
    const back = direction === 'back';
    const stack = back ? this.past : this.future;
    if (!samePlace(stack.at(-1), expected)) return false;
    stack.pop();
    this.remember(back ? this.future : this.past, source);
    return true;
  }

  describe() {
    return {
      back: this.past.length,
      forward: this.future.length,
      previous: this.target('back'),
      next: this.target('forward'),
    };
  }
}
