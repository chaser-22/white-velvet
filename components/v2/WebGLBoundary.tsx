"use client";

import { Component, type ReactNode } from "react";

type Props = {
  fallback: ReactNode;
  onError?: () => void;
  children: ReactNode;
};

/**
 * React Three Fiber rethrows WebGL start-up failures during render. Without this
 * boundary they reach app/error.tsx and replace the page over a decorative layer.
 */
export default class WebGLBoundary extends Component<Props, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    console.warn("WebGL scene unavailable, using static background.", error);
    this.props.onError?.();
  }

  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}
