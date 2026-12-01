import * as React from 'react';
import { Toast, ToastTitle, ToastBody, Toaster, useToastController, useId, Dialog, DialogSurface, DialogBody, DialogTitle, DialogContent, DialogActions, Button, Field, Textarea } from '@fluentui/react-components';

type Intent = 'success' | 'error' | 'warning' | 'info';
let push: ((msg: string, intent: Intent, body?: string) => void) | null = null;
export function notify(msg: string, intent: Intent = 'info', body?: string) {
  push?.(msg, intent, body);
}

export function ToastHost() {
  const id = useId('toaster');
  const { dispatchToast } = useToastController(id);
  React.useEffect(() => {
    push = (msg, intent, body) =>
      dispatchToast(<Toast><ToastTitle>{msg}</ToastTitle>{body && <ToastBody>{body}</ToastBody>}</Toast>, { intent, timeout: intent === 'error' ? 6000 : 3000, position: 'bottom-end' });
    return () => {
      push = null;
    };
  }, [dispatchToast]);
  return <Toaster toasterId={id} />;
}

interface ConfirmReq { title: string; body?: string; confirm?: string; danger?: boolean; input?: string; resolve: (v: string | false) => void }
let open: ((r: ConfirmReq) => void) | null = null;
/** Promise-based confirm dialog. With `input`, asks for text (e.g. a reason) and resolves to it. */
export function confirmDialog(o: Omit<ConfirmReq, 'resolve'>): Promise<string | false> {
  return new Promise((resolve) => (open ? open({ ...o, resolve }) : resolve(window.confirm(o.title) ? '' : false)));
}
export function ConfirmHost() {
  const [req, setReq] = React.useState<ConfirmReq | null>(null);
  const [text, setText] = React.useState('');
  React.useEffect(() => {
    open = (r) => {
      setText('');
      setReq(r);
    };
    return () => {
      open = null;
    };
  }, []);
  const done = (v: string | false) => {
    req?.resolve(v);
    setReq(null);
  };
  return (
    <Dialog open={!!req} onOpenChange={(_, d) => !d.open && done(false)}>
      <DialogSurface style={{ maxWidth: 440 }}>
        <DialogBody>
          <DialogTitle>{req?.title}</DialogTitle>
          <DialogContent>
            {req?.body && <p style={{ marginTop: 0 }}>{req.body}</p>}
            {req?.input !== undefined && (
              <Field label={req.input} required>
                <Textarea value={text} onChange={(_, d) => setText(d.value)} autoFocus resize="vertical" />
              </Field>
            )}
          </DialogContent>
          <DialogActions>
            <Button onClick={() => done(false)}>Cancel</Button>
            <Button appearance="primary" style={req?.danger ? { background: '#C50F1F' } : undefined} disabled={req?.input !== undefined && text.trim().length < 3} onClick={() => done(req?.input !== undefined ? text.trim() : '')}>
              {req?.confirm ?? 'Confirm'}
            </Button>
          </DialogActions>
        </DialogBody>
      </DialogSurface>
    </Dialog>
  );
}
