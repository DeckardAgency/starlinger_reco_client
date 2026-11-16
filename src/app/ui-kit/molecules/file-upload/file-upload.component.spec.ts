import { ComponentFixture, TestBed } from '@angular/core/testing';
import { FileUploadComponent, UploadedFile } from './file-upload.component';

function file(name: string, size: number, type = 'application/pdf'): File {
  return new File([new Uint8Array(size)], name, { type });
}

function transfer(files: File[]): DataTransfer {
  const data = new DataTransfer();
  files.forEach(f => data.items.add(f));
  return data;
}

describe('FileUploadComponent', () => {
  let fixture: ComponentFixture<FileUploadComponent>;
  let el: HTMLElement;
  let filesSelected: jasmine.Spy;
  let fileRemoved: jasmine.Spy;

  function setup(inputs: Record<string, unknown> = {}): void {
    fixture = TestBed.createComponent(FileUploadComponent);
    el = fixture.nativeElement;
    filesSelected = jasmine.createSpy('filesSelected');
    fileRemoved = jasmine.createSpy('fileRemoved');
    fixture.componentInstance.filesSelected.subscribe(filesSelected);
    fixture.componentInstance.fileRemoved.subscribe(fileRemoved);
    for (const [name, value] of Object.entries(inputs)) {
      fixture.componentRef.setInput(name, value);
    }
    fixture.detectChanges();
  }

  const picker = (): HTMLInputElement => el.querySelector('input[type="file"]')!;
  const dropzone = (): HTMLElement => el.querySelector<HTMLElement>('.ui-file-upload__dropzone')!;
  const listedNames = (): string[] =>
    Array.from(el.querySelectorAll('.ui-file-upload__file-name')).map(node => node.textContent!.trim());
  const listedSizes = (): string[] =>
    Array.from(el.querySelectorAll('.ui-file-upload__file-size')).map(node => node.textContent!.trim());
  const emittedNames = (): string[][] =>
    filesSelected.calls.allArgs().map(([files]) => (files as File[]).map(f => f.name));

  function pick(files: File[]): void {
    picker().files = transfer(files).files;
    picker().dispatchEvent(new Event('change'));
    fixture.detectChanges();
  }

  function drop(files: File[]): DragEvent {
    const event = new DragEvent('drop', { dataTransfer: transfer(files), bubbles: true, cancelable: true });
    dropzone().dispatchEvent(event);
    fixture.detectChanges();
    return event;
  }

  it('shows the label, the hint and the accepted types on the file field', () => {
    setup({ label: 'Attachments', hint: 'PDF up to 10 MB', accept: '.pdf', multiple: true });

    expect(el.querySelector('.ui-file-upload__label')!.textContent).toBe('Attachments');
    expect(el.querySelector('.ui-file-upload__hint')!.textContent).toBe('PDF up to 10 MB');
    expect(picker().accept).toBe('.pdf');
    expect(picker().multiple).toBeTrue();
    expect(el.querySelector('.ui-file-upload__files')).toBeNull();
  });

  it('opens the file picker when the drop zone is clicked', () => {
    setup();
    const open = spyOn(picker(), 'click');

    dropzone().click();

    expect(open).toHaveBeenCalledTimes(1);
  });

  it('emits and lists a picked file with its size', () => {
    setup();

    pick([file('offer.pdf', 1536)]);

    expect(emittedNames()).toEqual([['offer.pdf']]);
    expect(listedNames()).toEqual(['offer.pdf']);
    expect(listedSizes()).toEqual(['1.5 KB']);
  });

  it('formats sizes in bytes, kilobytes and megabytes', () => {
    setup({ multiple: true });

    pick([file('a.txt', 500), file('b.txt', 2048), file('c.txt', 3 * 1024 * 1024)]);

    expect(listedSizes()).toEqual(['500 B', '2.0 KB', '3.0 MB']);
  });

  it('keeps only the first file in single mode and replaces it on the next pick', () => {
    setup();

    pick([file('first.pdf', 10), file('second.pdf', 10)]);
    expect(listedNames()).toEqual(['first.pdf']);

    pick([file('third.pdf', 10)]);
    expect(listedNames()).toEqual(['third.pdf']);
    expect(emittedNames()).toEqual([['first.pdf'], ['third.pdf']]);
  });

  it('adds to the list in multiple mode', () => {
    setup({ multiple: true });

    pick([file('a.pdf', 10)]);
    pick([file('b.pdf', 10), file('c.pdf', 10)]);

    expect(listedNames()).toEqual(['a.pdf', 'b.pdf', 'c.pdf']);
    expect(emittedNames()).toEqual([['a.pdf'], ['b.pdf', 'c.pdf']]);
  });

  it('leaves out files larger than the size limit', () => {
    setup({ multiple: true, maxSize: 1000 });

    pick([file('small.pdf', 1000), file('large.pdf', 1001)]);

    expect(emittedNames()).toEqual([['small.pdf']]);
    expect(listedNames()).toEqual(['small.pdf']);
  });

  it('accepts no more files than the maximum count', () => {
    setup({ multiple: true, maxFiles: 3 });

    pick([file('a.pdf', 10), file('b.pdf', 10)]);
    pick([file('c.pdf', 10), file('d.pdf', 10)]);

    expect(listedNames()).toEqual(['a.pdf', 'b.pdf', 'c.pdf']);
    expect(emittedNames()).toEqual([['a.pdf', 'b.pdf'], ['c.pdf']]);
  });

  it('ignores further files once the maximum count is reached', () => {
    setup({ multiple: true, maxFiles: 1 });
    pick([file('a.pdf', 10)]);
    filesSelected.calls.reset();

    pick([file('b.pdf', 10)]);

    expect(filesSelected).not.toHaveBeenCalled();
    expect(listedNames()).toEqual(['a.pdf']);
  });

  it('removes a listed file, reports it and frees its slot', () => {
    setup({ multiple: true, maxFiles: 2 });
    pick([file('a.pdf', 10), file('b.pdf', 10)]);
    const open = spyOn(picker(), 'click');

    el.querySelectorAll<HTMLButtonElement>('.ui-file-upload__file-remove')[0].click();
    fixture.detectChanges();

    expect(listedNames()).toEqual(['b.pdf']);
    expect((fileRemoved.calls.mostRecent().args[0] as UploadedFile).file.name).toBe('a.pdf');
    expect(open).not.toHaveBeenCalled();

    pick([file('c.pdf', 10)]);
    expect(listedNames()).toEqual(['b.pdf', 'c.pdf']);
  });

  it('shows a preview for images only', () => {
    setup({ multiple: true });

    pick([file('photo.png', 10, 'image/png'), file('offer.pdf', 10)]);

    const previews = el.querySelectorAll<HTMLImageElement>('.ui-file-upload__file-preview img');
    expect(previews.length).toBe(1);
    expect(previews[0].alt).toBe('photo.png');
    expect(previews[0].src).toMatch(/^blob:/);
  });

  describe('drag and drop', () => {
    it('highlights the drop zone while a file is dragged over it', () => {
      setup();

      const over = new DragEvent('dragover', { bubbles: true, cancelable: true });
      dropzone().dispatchEvent(over);
      fixture.detectChanges();
      expect(over.defaultPrevented).toBeTrue();
      expect(dropzone().classList).toContain('ui-file-upload__dropzone--dragging');

      dropzone().dispatchEvent(new DragEvent('dragleave', { bubbles: true, cancelable: true }));
      fixture.detectChanges();
      expect(dropzone().classList).not.toContain('ui-file-upload__dropzone--dragging');
    });

    it('takes dropped files and keeps the browser from opening them', () => {
      setup({ multiple: true });

      const event = drop([file('a.pdf', 10), file('b.pdf', 10)]);

      expect(event.defaultPrevented).toBeTrue();
      expect(emittedNames()).toEqual([['a.pdf', 'b.pdf']]);
      expect(dropzone().classList).not.toContain('ui-file-upload__dropzone--dragging');
    });

    it('applies the size limit to dropped files', () => {
      setup({ multiple: true, maxSize: 100 });

      drop([file('large.pdf', 101), file('small.pdf', 100)]);

      expect(listedNames()).toEqual(['small.pdf']);
    });
  });

  describe('disabled', () => {
    it('does not open the picker, highlight or take dropped files', () => {
      setup({ disabled: true });
      const open = spyOn(picker(), 'click');

      dropzone().click();
      dropzone().dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true }));
      fixture.detectChanges();
      const event = drop([file('a.pdf', 10)]);

      expect(picker().disabled).toBeTrue();
      expect(open).not.toHaveBeenCalled();
      expect(dropzone().classList).not.toContain('ui-file-upload__dropzone--dragging');
      expect(event.defaultPrevented).toBeTrue();
      expect(filesSelected).not.toHaveBeenCalled();
    });
  });

  it('shows the error passed in by the host', () => {
    setup({ error: 'Please attach the signed offer' });

    expect(el.querySelector('.ui-file-upload__error')!.textContent).toBe('Please attach the signed offer');
    expect(dropzone().classList).toContain('ui-file-upload__dropzone--error');
  });
});
