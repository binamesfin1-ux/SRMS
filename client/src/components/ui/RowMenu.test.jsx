// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import RowMenu from './RowMenu';

afterEach(() => cleanup());

function renderMenu(items) {
  const onClick = vi.fn();
  const view = render(
    <MemoryRouter>
      <div style={{ overflow: 'hidden', position: 'relative', zIndex: 1 }}>
        <RowMenu
          title="Exam actions"
          items={items || [
            { label: 'Questions', onClick },
            { label: 'Delete', danger: true, onClick }
          ]}
        />
      </div>
    </MemoryRouter>
  );
  return { ...view, onClick };
}

describe('RowMenu', () => {
  it('portals its menu out of a clipping container and anchors it fixed in the body', () => {
    renderMenu();
    const trigger = screen.getByRole('button', { name: 'Exam actions' });
    fireEvent.click(trigger);

    const menu = screen.getByRole('menu', { name: 'Exam actions' });
    expect(menu.parentElement).toBe(document.body);
    expect(menu.className).toContain('row-menu-list');
    expect(menu.className).toContain('row-menu-fixed');
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    expect(within(menu).getByRole('menuitem', { name: 'Questions' })).toBeTruthy();
    expect(within(menu).getByRole('menuitem', { name: 'Delete' })).toBeTruthy();
  });

  it('chooses a fixed viewport position and stays open while its own list scrolls', () => {
    renderMenu(Array.from({ length: 8 }, (_, i) => ({ label: `Action ${i}`, onClick: vi.fn() })));
    const trigger = screen.getByRole('button', { name: 'Exam actions' });
    trigger.getBoundingClientRect = () => ({
      top: 300, bottom: 330, left: 500, right: 530, width: 30, height: 30, x: 500, y: 300, toJSON() {}
    });
    fireEvent.click(trigger);

    const menu = screen.getByRole('menu', { name: 'Exam actions' });
    expect(menu.style.position === '' || menu.style.position === 'fixed').toBe(true);
    expect(parseFloat(menu.style.top)).toBeGreaterThanOrEqual(8);
    expect(parseFloat(menu.style.left)).toBeGreaterThanOrEqual(8);
    expect(menu.style.maxHeight).toBe('calc(100vh - 16px)');

    // Scrolling the menu itself must not dismiss it.
    fireEvent.scroll(menu);
    expect(screen.getByRole('menu', { name: 'Exam actions' })).toBeTruthy();

    // Scrolling the page underneath does close it so it never drifts from its row.
    fireEvent.scroll(document.body);
    expect(screen.queryByRole('menu', { name: 'Exam actions' })).toBeNull();
  });

  it('closes after choosing an action and on Escape', () => {
    const { onClick } = renderMenu();
    const trigger = screen.getByRole('button', { name: 'Exam actions' });

    fireEvent.click(trigger);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Questions' }));
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('menu')).toBeNull();

    fireEvent.click(trigger);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it('closes on an outside click', () => {
    renderMenu();
    const trigger = screen.getByRole('button', { name: 'Exam actions' });
    fireEvent.click(trigger);
    expect(screen.getByRole('menu')).toBeTruthy();
    fireEvent.mouseDown(document.body);
    expect(screen.queryByRole('menu')).toBeNull();
  });
});
