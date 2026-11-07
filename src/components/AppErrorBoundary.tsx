import {Component, Fragment, type ReactNode} from 'react';

import {rememberError} from '../services/errors/crashGuard';

type Props = {children: ReactNode};
type State = {generation: number; failed: boolean};

/**
 * A render error would otherwise unmount the whole tree and leave a blank screen mid-route.
 * The screens remount on the next frame; trip state lives in the stores and survives.
 * Repeated failures back off so a persistent error cannot spin the CPU.
 */
export class AppErrorBoundary extends Component<Props, State> {
  state: State = {generation: 0, failed: false};
  private failures: number[] = [];
  private timer: ReturnType<typeof setTimeout> | null = null;

  static getDerivedStateFromError(): Partial<State> {
    return {failed: true};
  }

  componentDidCatch(error: unknown): void {
    rememberError(error, 'render');
    const now = Date.now();
    this.failures = [...this.failures.filter(at => now - at < 30_000), now];
    const delay = this.failures.length > 3 ? 3000 : 50;
    if (this.timer) {
      clearTimeout(this.timer);
    }
    this.timer = setTimeout(() => {
      this.timer = null;
      this.setState(state => ({generation: state.generation + 1, failed: false}));
    }, delay);
  }

  componentWillUnmount(): void {
    if (this.timer) {
      clearTimeout(this.timer);
    }
  }

  render(): ReactNode {
    if (this.state.failed) {
      return null;
    }
    return <Fragment key={this.state.generation}>{this.props.children}</Fragment>;
  }
}
