import * as React from 'react';
import { Button, Title3, Body1, tokens } from '@fluentui/react-components';
import { ErrorCircle48Regular } from '@fluentui/react-icons';
import { APP_VERSION } from '../version';

interface State { error: Error | null }
/** Global and per-module error boundary with a friendly crash screen and "copy diagnostics". */
export class ErrorBoundary extends React.Component<{ children: React.ReactNode; scope?: string }, State> {
  state: State = { error: null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error(`[${this.props.scope ?? 'app'}]`, error.message, info.componentStack?.split('\n').slice(0, 4).join(' '));
  }
  diagnostics() {
    const e = this.state.error;
    return JSON.stringify({ app: 'MicroFlow', version: APP_VERSION, scope: this.props.scope ?? 'app', route: location.hash, error: e?.message, stack: e?.stack?.split('\n').slice(0, 8), ua: navigator.userAgent, at: new Date().toISOString() }, null, 2);
  }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div role="alert" style={{ display: 'grid', placeItems: 'center', padding: 48, height: '100%', boxSizing: 'border-box' }}>
        <div style={{ maxWidth: 480, textAlign: 'center', display: 'grid', gap: 12, justifyItems: 'center' }}>
          <ErrorCircle48Regular style={{ color: tokens.colorPaletteRedForeground1 }} />
          <Title3>Something went wrong</Title3>
          <Body1 style={{ color: tokens.colorNeutralForeground3 }}>{this.props.scope ? `The ${this.props.scope} module hit an unexpected problem.` : 'An unexpected problem occurred.'} Your data is safe – nothing was lost.</Body1>
          <code style={{ fontSize: 12, color: tokens.colorNeutralForeground3 }}>{this.state.error.message}</code>
          <div style={{ display: 'flex', gap: 8 }}>
            <Button appearance="primary" onClick={() => this.setState({ error: null })}>Try again</Button>
            <Button onClick={() => void navigator.clipboard?.writeText(this.diagnostics())}>Copy diagnostics</Button>
            <Button onClick={() => { location.hash = '#/'; location.reload(); }}>Reload app</Button>
          </div>
        </div>
      </div>
    );
  }
}
