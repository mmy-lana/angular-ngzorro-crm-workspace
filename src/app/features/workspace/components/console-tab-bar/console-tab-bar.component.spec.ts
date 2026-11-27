import { TestBed } from '@angular/core/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { provideNzIcons } from 'ng-zorro-antd/icon';
import { describe, expect, it, beforeEach } from 'vitest';
import { ConsoleTabBarComponent, NavigationTarget } from './console-tab-bar.component';
import { SupportedIcon, WorkspaceTab } from '@core/models/crm.models';
import { APP_ICONS } from '../../../../app.config';

function tab(id: string, title: string, icon: SupportedIcon): WorkspaceTab {
  return {
    id,
    title,
    entityType: 'LIST',
    entityId: null,
    icon,
    isDirty: false,
    closable: true,
    activeSubTabKey: 'overview'
  };
}

const TABS: readonly WorkspaceTab[] = [
  tab('t1', 'Accounts', 'team'),
  tab('t2', 'Opportunities', 'dollar'),
  tab('t3', 'Pipeline', 'dashboard'),
  tab('t4', 'Overflow tab', 'team')
];

/** The dropdown overlay layer, if currently shown. */
function dropdownLayer(): HTMLElement | null {
  const candidates = Array.from(document.querySelectorAll<HTMLElement>('.ant-dropdown'));
  return (
    candidates.find(
      (el) => el.style.display !== 'none' && !el.classList.contains('ant-dropdown-hidden')
    ) ?? null
  );
}

async function flushOverlay(): Promise<void> {
  // ng-zorro audits dropdown visibility with auditTime(150); wait past it.
  await new Promise((resolve) => setTimeout(resolve, 250));
}

describe('ConsoleTabBarComponent — launcher dropdown (UI-001 regression)', () => {
  beforeEach(async () => {
    document.body.innerHTML = '';
    await TestBed.configureTestingModule({
      imports: [ConsoleTabBarComponent],
      providers: [provideNoopAnimations(), provideNzIcons(APP_ICONS)]
    }).compileComponents();
  });

  function mount(): ReturnType<typeof TestBed.createComponent<ConsoleTabBarComponent>> {
    const fixture = TestBed.createComponent(ConsoleTabBarComponent);
    fixture.componentRef.setInput('tabs', TABS);
    fixture.componentRef.setInput('activeTabId', 't1');
    fixture.detectChanges();
    return fixture;
  }

  it('opens the launcher dropdown and keeps it open until a destination is chosen', async () => {
    const fixture = mount();
    const emitted: NavigationTarget[] = [];
    fixture.componentInstance.navigateObject.subscribe((target) => emitted.push(target));

    const launcher = fixture.nativeElement.querySelector('.tab-bar__launcher') as HTMLElement;
    launcher.click();
    fixture.detectChanges();
    await flushOverlay();
    // The audited open (auditTime 150) sets nzVisible outside the first CD
    // pass; sync the input binding before relying on it to close again.
    fixture.detectChanges();

    expect(dropdownLayer()).not.toBeNull();

    const items = Array.from(
      (dropdownLayer() ?? document).querySelectorAll<HTMLButtonElement>('button.tab-bar__menu-item')
    );
    const accounts = items.find((b) => b.textContent?.includes('Accounts'));
    expect(accounts).toBeTruthy();
    accounts?.click();
    fixture.detectChanges();
    await flushOverlay();

    // UI-001: the overlay must not survive the selection.
    expect(dropdownLayer()).toBeNull();
    expect(emitted).toEqual(['ACCOUNTS']);
  });

  it('closes the overflow dropdown after selecting a tab and emits the id', async () => {
    const fixture = mount();
    const emitted: string[] = [];
    fixture.componentInstance.tabSelect.subscribe((id) => emitted.push(id));

    const overflow = fixture.nativeElement.querySelector('.tab-bar__overflow') as HTMLElement;
    overflow.click();
    fixture.detectChanges();
    await flushOverlay();
    fixture.detectChanges(); // sync audited nzVisibleChange(true) into the binding

    expect(dropdownLayer()).not.toBeNull();

    const items = Array.from(
      (dropdownLayer() ?? document).querySelectorAll<HTMLButtonElement>('button.tab-bar__menu-item')
    );
    const overflowTab = items.find((b) => b.textContent?.includes('Overflow tab'));
    expect(overflowTab).toBeTruthy();
    overflowTab?.click();
    fixture.detectChanges();
    await flushOverlay();

    expect(dropdownLayer()).toBeNull();
    expect(emitted).toEqual(['t4']);
  });
});
