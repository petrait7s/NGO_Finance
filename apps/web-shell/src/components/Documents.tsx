import * as React from 'react';
import { Button, Caption1, Dialog, DialogBody, DialogSurface, DialogTitle, DialogContent, DialogActions, Text, tokens } from '@fluentui/react-components';
import { Attach20Regular, Document24Regular, Image24Regular, Delete20Regular, Camera20Regular } from '@fluentui/react-icons';
import { EmptyState } from '@microflow/ui';
import { useM, useQ, api } from '../state/hooks';
import { useCan } from '../state/store';
import { pickImageFile, takePhoto } from '../platform/native';
import { confirmDialog } from './feedback';

/** Attach / preview / remove documents (PDF & images) for any entity. */
export function DocumentsPanel({ entityType, entityId }: { entityType: 'member' | 'loan' | 'voucher' | 'staff' | 'project'; entityId: string }) {
  const can = useCan();
  const list = useQ(['docs', entityType, entityId], (a) => a.documents.list({ entityType, entityId }));
  const add = useM((a, d: { name: string; mime: string; data: string; docType: string }) => a.documents.add({ entityType, entityId, ...d }), { success: 'Document attached' });
  const del = useM((a, id: string) => a.documents.remove({ id }), { success: 'Document removed' });
  const [preview, setPreview] = React.useState<{ name: string; mime: string; data: string } | null>(null);
  const attach = async (camera: boolean) => {
    const url = camera ? await takePhoto() : await pickImageFile('image/*,application/pdf');
    if (!url) return;
    const mime = url.slice(5, url.indexOf(';'));
    add.mutate({ name: camera ? `Photo ${new Date().toLocaleString('en-GB')}` : mime.includes('pdf') ? 'Document.pdf' : 'Image', mime, data: url, docType: camera ? 'photo' : 'kyc' });
  };
  return (
    <div style={{ display: 'grid', gap: 12 }}>
      {can('documents', 'create') && (
        <div style={{ display: 'flex', gap: 8 }}>
          <Button icon={<Attach20Regular />} onClick={() => attach(false)}>Attach file</Button>
          <Button icon={<Camera20Regular />} onClick={() => attach(true)}>Take photo</Button>
        </div>
      )}
      {list.data?.length === 0 && <EmptyState icon={<Document24Regular />} title="No documents" body="Attach NID copies, agreements, photos or receipts." />}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: 8 }}>
        {list.data?.map((d) => (
          <div key={d.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: 10, borderRadius: 8, border: `1px solid ${tokens.colorNeutralStroke2}`, cursor: 'pointer' }} onClick={async () => setPreview(await api().documents.get({ id: d.id }))}>
            {d.mime.startsWith('image') ? <Image24Regular /> : <Document24Regular />}
            <div style={{ flex: 1, minWidth: 0 }}><Text block truncate wrap={false}>{d.name}</Text><Caption1>{(d.size / 1024).toFixed(0)} KB</Caption1></div>
            {can('documents', 'delete') && <Button size="small" appearance="subtle" icon={<Delete20Regular />} onClick={async (e) => { e.stopPropagation(); if ((await confirmDialog({ title: 'Remove document?', danger: true, confirm: 'Remove' })) !== false) del.mutate(d.id); }} />}
          </div>
        ))}
      </div>
      <Dialog open={!!preview} onOpenChange={(_, d) => !d.open && setPreview(null)}>
        <DialogSurface style={{ maxWidth: 900 }}>
          <DialogBody>
            <DialogTitle>{preview?.name}</DialogTitle>
            <DialogContent>
              {preview?.mime.startsWith('image') ? <img src={preview.data} alt={preview.name} style={{ maxWidth: '100%', maxHeight: '70vh', display: 'block', margin: '0 auto' }} /> : preview && <iframe title={preview.name} src={preview.data} style={{ width: '100%', height: '70vh', border: 0 }} />}
            </DialogContent>
            <DialogActions><Button onClick={() => setPreview(null)}>Close</Button></DialogActions>
          </DialogBody>
        </DialogSurface>
      </Dialog>
    </div>
  );
}
