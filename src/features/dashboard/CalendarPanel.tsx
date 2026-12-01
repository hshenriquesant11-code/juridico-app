import { useState } from "react";

const weekDays = ["SEG", "TER", "QUA", "QUI", "SEX", "SÁB", "DOM"];

export function CalendarPanel() {
  const [visibleMonth, setVisibleMonth] = useState(() => {
    const today = new Date();
    return new Date(today.getFullYear(), today.getMonth(), 1);
  });
  const [selectedDate, setSelectedDate] = useState(() => new Date());

  const year = visibleMonth.getFullYear();
  const month = visibleMonth.getMonth();
  const today = new Date();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const firstWeekday = (new Date(year, month, 1).getDay() + 6) % 7;
  const previousMonthDays = new Date(year, month, 0).getDate();
  const total = firstWeekday + daysInMonth > 35 ? 42 : 35;
  const cells = Array.from({ length: total }, (_, index) => {
    const dayNumber = index - firstWeekday + 1;
    if (dayNumber < 1) {
      return {
        date: new Date(year, month - 1, previousMonthDays + dayNumber),
        inMonth: false,
      };
    }
    if (dayNumber > daysInMonth) {
      return {
        date: new Date(year, month + 1, dayNumber - daysInMonth),
        inMonth: false,
      };
    }
    return { date: new Date(year, month, dayNumber), inMonth: true };
  });

  const eventDays = new Set(
    [today.getDate() + 2, today.getDate() + 4, today.getDate() + 7].filter(
      (day) => day > 0 && day <= daysInMonth,
    ),
  );
  const monthLabel = new Intl.DateTimeFormat("pt-BR", {
    month: "long",
    year: "numeric",
  }).format(visibleMonth);
  const selectedLabel = new Intl.DateTimeFormat("pt-BR", {
    day: "2-digit",
    month: "long",
  }).format(selectedDate);
  const changeMonth = (amount: number) => {
    const next = new Date(year, month + amount, 1);
    setVisibleMonth(next);
    setSelectedDate(next);
  };

  return (
    <article className="panel calendar-panel">
      <div className="panel-heading">
        <div>
          <h2>Agenda</h2>
          <p>Visualização demonstrativa do calendário</p>
        </div>
      </div>
      <div className="calendar-date">
        <button
          className="icon-button calendar-arrow"
          aria-label="Mês anterior"
          onClick={() => changeMonth(-1)}
        >
          ‹
        </button>
        <strong>{monthLabel}</strong>
        <button
          className="icon-button calendar-arrow"
          aria-label="Próximo mês"
          onClick={() => changeMonth(1)}
        >
          ›
        </button>
      </div>
      <div className="calendar-grid calendar-week">
        {weekDays.map((weekday) => (
          <span key={weekday}>{weekday}</span>
        ))}
      </div>
      <div className="calendar-grid calendar-days">
        {cells.map(({ date, inMonth }, index) => {
          const isSelected =
            date.toDateString() === selectedDate.toDateString();
          const isToday = date.toDateString() === today.toDateString();
          const hasEvent = inMonth && eventDays.has(date.getDate());
          return (
            <button
              key={`${date.getFullYear()}-${date.getMonth()}-${date.getDate()}-${index}`}
              type="button"
              className={`${inMonth ? "" : "muted-day"} ${isSelected ? "selected-day" : ""} ${hasEvent ? "has-event" : ""} ${isToday ? "today-day" : ""}`}
              aria-label={new Intl.DateTimeFormat("pt-BR", {
                dateStyle: "full",
              }).format(date)}
              aria-pressed={isSelected}
              onClick={() => {
                setSelectedDate(date);
                if (!inMonth)
                  setVisibleMonth(
                    new Date(date.getFullYear(), date.getMonth(), 1),
                  );
              }}
            >
              {date.getDate()}
            </button>
          );
        })}
      </div>
      <div className="calendar-bottom">
        <span className="event-dot" />
        <span>
          Data selecionada: <strong>{selectedLabel}</strong>
        </span>
        <span className="calendar-demo-caption">Exemplo</span>
      </div>
    </article>
  );
}
