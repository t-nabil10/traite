/**
 * Calendrier mensuel interactif des échéances.
 */

import { getDaysInMonth, getMonthLabelFr, pad2 } from "../utils/dates.js";
import { badge, escapeHtml } from "../utils/dom.js";
import { icon } from "../utils/icons.js";
import { formatMoney } from "../utils/money.js";

const WEEKDAYS = ["Lun", "Mar", "Mer", "Jeu", "Ven", "Sam", "Dim"];

export function renderMonthlyCalendar({
  year,
  month,
  echeances,
  traitesMap,
  todayIso,
  selectedDate = null,
  currency = "MAD",
}) {
  const daysInMonth = getDaysInMonth(year, month);
  const firstJsDay = new Date(year, month - 1, 1).getDay(); // 0=dim..6=sam
  const leadingEmpty = (firstJsDay + 6) % 7; // lundi = 0

  const ymPrefix = `${year}-${pad2(month)}`;
  const byDay = new Map();
  for (const e of echeances) {
    if (String(e.due_date).startsWith(ymPrefix)) {
      const list = byDay.get(e.due_date) || [];
      list.push(e);
      byDay.set(e.due_date, list);
    }
  }

  let cells = "";
  for (let i = 0; i < leadingEmpty; i++) {
    cells += `<div class="calendar-day calendar-day--empty" aria-hidden="true"></div>`;
  }

  for (let d = 1; d <= daysInMonth; d++) {
    const iso = `${year}-${pad2(month)}-${pad2(d)}`;
    const dayItems = byDay.get(iso) || [];
    const isToday = iso === todayIso;
    const isSelected = iso === selectedDate;
    const dots = dayItems
      .slice(0, 4)
      .map((e) => `<span class="calendar-dot calendar-dot--${escapeHtml(e.status)}"></span>`)
      .join("");

    const classes = [
      "calendar-day",
      isToday ? "calendar-day--today" : "",
      isSelected ? "calendar-day--selected" : "",
    ]
      .filter(Boolean)
      .join(" ");

    cells += `
      <button type="button" class="${classes}" data-cal-date="${iso}" aria-label="${d} ${getMonthLabelFr(year, month)}${dayItems.length ? `, ${dayItems.length} échéance(s)` : ""}">
        <span>${d}</span>
        <span class="calendar-dots">${dots}</span>
      </button>
    `;
  }

  const selectedItems = selectedDate ? byDay.get(selectedDate) || [] : [];

  return `
    <div>
      <div class="calendar-header">
        <button type="button" class="btn btn--secondary btn--icon btn--sm" data-cal-nav="prev" aria-label="Mois précédent">
          ${icon("chevronLeft", 16)}
        </button>
        <div class="calendar-header__title">${escapeHtml(getMonthLabelFr(year, month))}</div>
        <button type="button" class="btn btn--secondary btn--icon btn--sm" data-cal-nav="next" aria-label="Mois suivant">
          ${icon("chevronRight", 16)}
        </button>
      </div>

      <div class="calendar-grid">
        ${WEEKDAYS.map((w) => `<div class="calendar-weekday">${w}</div>`).join("")}
        ${cells}
      </div>

      <div class="calendar-legend">
        <span class="calendar-legend__item"><span class="calendar-dot calendar-dot--paid"></span>Payée</span>
        <span class="calendar-legend__item"><span class="calendar-dot calendar-dot--due"></span>À payer</span>
        <span class="calendar-legend__item"><span class="calendar-dot calendar-dot--overdue"></span>En retard</span>
        <span class="calendar-legend__item"><span class="calendar-dot calendar-dot--upcoming"></span>À venir</span>
      </div>

      ${
        selectedDate
          ? `
          <div class="divider"></div>
          <div>
            <div class="text-xs fw-700 text-muted mb-2" style="text-transform:uppercase;letter-spacing:0.05em;">
              Échéances du ${escapeHtml(selectedDate.split("-").reverse().join("/"))}
            </div>
            ${
              selectedItems.length === 0
                ? `<p class="text-sm text-muted">Aucune échéance prévue à cette date.</p>`
                : `<div class="item-list">
                    ${selectedItems
                      .map((e) => {
                        const t = traitesMap.get(e.traite_id);
                        return `
                        <div class="item-row">
                          <div class="item-row__info">
                            <div class="item-row__title truncate">${escapeHtml(t?.name || "Traite")}</div>
                            <div class="item-row__meta">${badge(e.status)}</div>
                          </div>
                          <div class="item-row__right">
                            <span class="item-row__amount">${escapeHtml(formatMoney(e.expected_amount, currency))}</span>
                            ${
                              e.status !== "paid" && e.status !== "cancelled"
                                ? `<button type="button" class="btn btn--teal btn--sm" data-action="pay-echeance" data-id="${e.id}">Payer</button>`
                                : ""
                            }
                          </div>
                        </div>`;
                      })
                      .join("")}
                  </div>`
            }
          </div>`
          : ""
      }
    </div>
  `;
}
