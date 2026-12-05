'use client';

import { EmptyState } from '@/components/ui/empty-state';
import { useBoardResolutionEditorState } from '@/views/intern/useBoardResolutionEditorState';
import { BoardResolutionEditorView } from '@/views/intern/BoardResolutionEditorView';

export default function BoardResolutionEditor() {
  const vm = useBoardResolutionEditorState({});
  if (!vm.eng) {
    return (
      <div className="p-6">
        <EmptyState tone="notice" title="Not assigned to you" />
      </div>
    );
  }
  return <BoardResolutionEditorView {...vm} />;
}
