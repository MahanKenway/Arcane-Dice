var __defProp = Object.defineProperty;
var __name = (target, value) => __defProp(target, "name", { value, configurable: true });

// node_modules/@cloudflare/actors/dist/core/src/index.js
import { env, DurableObject, WorkerEntrypoint } from "cloudflare:workers";

// node_modules/@cloudflare/actors/dist/storage/src/sql-schema-migrations.js
var __classPrivateFieldSet = function(receiver, state, value, kind, f) {
  if (kind === "m") throw new TypeError("Private method is not writable");
  if (kind === "a" && !f) throw new TypeError("Private accessor was defined without a setter");
  if (typeof state === "function" ? receiver !== state || !f : !state.has(receiver)) throw new TypeError("Cannot write private member to an object whose class did not declare it");
  return kind === "a" ? f.call(receiver, value) : f ? f.value = value : state.set(receiver, value), value;
};
var __classPrivateFieldGet = function(receiver, state, kind, f) {
  if (kind === "a" && !f) throw new TypeError("Private accessor was defined without a getter");
  if (typeof state === "function" ? receiver !== state || !f : !state.has(receiver)) throw new TypeError("Cannot read private member from an object whose class did not declare it");
  return kind === "m" ? f : kind === "a" ? f.call(receiver) : f ? f.value : state.get(receiver);
};
var _SQLSchemaMigrations_instances;
var _SQLSchemaMigrations__config;
var _SQLSchemaMigrations__migrations;
var _SQLSchemaMigrations__lastMigrationMonotonicId;
var _SQLSchemaMigrations__lastMigrationIDKeyName;
var SQLSchemaMigrations = class {
  static {
    __name(this, "SQLSchemaMigrations");
  }
  constructor(config) {
    _SQLSchemaMigrations_instances.add(this);
    _SQLSchemaMigrations__config.set(this, void 0);
    _SQLSchemaMigrations__migrations.set(this, void 0);
    _SQLSchemaMigrations__lastMigrationMonotonicId.set(this, -1);
    __classPrivateFieldSet(this, _SQLSchemaMigrations__config, config, "f");
    const migrations = [...config.migrations];
    migrations.sort((a, b) => a.idMonotonicInc - b.idMonotonicInc);
    const idSeen = /* @__PURE__ */ new Set();
    migrations.forEach((m) => {
      if (m.idMonotonicInc < 0) {
        throw new Error(`migration ID cannot be negative: ${m.idMonotonicInc}`);
      }
      if (idSeen.has(m.idMonotonicInc)) {
        throw new Error(`duplicate migration ID detected: ${m.idMonotonicInc}`);
      }
      idSeen.add(m.idMonotonicInc);
    });
    __classPrivateFieldSet(this, _SQLSchemaMigrations__migrations, migrations, "f");
  }
  /**
   * This is a quick check based on the in memory tracker of last migration ran,
   * therefore this always returns `true` until `runAll` runs at least once.
   * @returns `true` if the `migrations` list provided has not been ran in full yet.
   */
  hasMigrationsToRun() {
    if (!__classPrivateFieldGet(this, _SQLSchemaMigrations__migrations, "f").length) {
      return false;
    }
    return __classPrivateFieldGet(this, _SQLSchemaMigrations__lastMigrationMonotonicId, "f") !== __classPrivateFieldGet(this, _SQLSchemaMigrations__migrations, "f")[__classPrivateFieldGet(this, _SQLSchemaMigrations__migrations, "f").length - 1].idMonotonicInc;
  }
  /**
   * Runs all the migrations that haven't already ran. The `idMonotonicInc` of each migration is used
   * to track which migrations ran or not. New migrations should always have higher `idMonotonicInc`
   * than older ones!
   *
   * @param sqlGen An optional callback function to generate the SQL statement of a given migration at runtime.
   *               If the migration entry already has a valid `sql` statement this callback is NOT called.
   * @returns The numbers of rows read and written throughout the migration execution.
   */
  async runAll(sqlGen) {
    const result = {
      rowsRead: 0,
      rowsWritten: 0
    };
    if (!this.hasMigrationsToRun()) {
      return result;
    }
    __classPrivateFieldSet(this, _SQLSchemaMigrations__lastMigrationMonotonicId, await __classPrivateFieldGet(this, _SQLSchemaMigrations__config, "f").doStorage.get(__classPrivateFieldGet(this, _SQLSchemaMigrations_instances, "m", _SQLSchemaMigrations__lastMigrationIDKeyName).call(this)) ?? -1, "f");
    let idx = 0, sz = __classPrivateFieldGet(this, _SQLSchemaMigrations__migrations, "f").length;
    while (idx < sz && __classPrivateFieldGet(this, _SQLSchemaMigrations__migrations, "f")[idx].idMonotonicInc <= __classPrivateFieldGet(this, _SQLSchemaMigrations__lastMigrationMonotonicId, "f")) {
      idx += 1;
    }
    if (idx >= sz) {
      return result;
    }
    const doSql = __classPrivateFieldGet(this, _SQLSchemaMigrations__config, "f").doStorage.sql;
    const migrationsToRun = __classPrivateFieldGet(this, _SQLSchemaMigrations__migrations, "f").slice(idx);
    await __classPrivateFieldGet(this, _SQLSchemaMigrations__config, "f").doStorage.transaction(async () => {
      let _lastMigrationMonotonicId = __classPrivateFieldGet(this, _SQLSchemaMigrations__lastMigrationMonotonicId, "f");
      migrationsToRun.forEach((migration) => {
        let query = migration.sql ?? sqlGen?.(migration.idMonotonicInc);
        if (!query) {
          throw new Error(`migration with neither 'sql' nor 'sqlGen' provided: ${migration.idMonotonicInc}`);
        }
        const cursor = doSql.exec(query);
        let _ = cursor.toArray();
        result.rowsRead += cursor.rowsRead;
        result.rowsWritten += cursor.rowsWritten;
        _lastMigrationMonotonicId = migration.idMonotonicInc;
      });
      __classPrivateFieldSet(this, _SQLSchemaMigrations__lastMigrationMonotonicId, _lastMigrationMonotonicId, "f");
      await __classPrivateFieldGet(this, _SQLSchemaMigrations__config, "f").doStorage.put(__classPrivateFieldGet(this, _SQLSchemaMigrations_instances, "m", _SQLSchemaMigrations__lastMigrationIDKeyName).call(this), __classPrivateFieldGet(this, _SQLSchemaMigrations__lastMigrationMonotonicId, "f"));
    });
    return result;
  }
};
_SQLSchemaMigrations__config = /* @__PURE__ */ new WeakMap(), _SQLSchemaMigrations__migrations = /* @__PURE__ */ new WeakMap(), _SQLSchemaMigrations__lastMigrationMonotonicId = /* @__PURE__ */ new WeakMap(), _SQLSchemaMigrations_instances = /* @__PURE__ */ new WeakSet(), _SQLSchemaMigrations__lastMigrationIDKeyName = /* @__PURE__ */ __name(function _SQLSchemaMigrations__lastMigrationIDKeyName2() {
  return "__sql_migrations_lastID";
}, "_SQLSchemaMigrations__lastMigrationIDKeyName");

// node_modules/@cloudflare/actors/dist/storage/src/index.js
var Storage = class {
  static {
    __name(this, "Storage");
  }
  /**
   * Gets the current migrations array
   */
  get migrations() {
    return this._migrationsArray;
  }
  /**
   * Sets the migrations array and updates the SQLSchemaMigrations instance if available
   */
  set migrations(value) {
    this._migrationsArray = value;
    if (this.raw && this._migrations) {
      this._migrations = new SQLSchemaMigrations({
        doStorage: this.raw,
        migrations: value
      });
    }
  }
  /**
   * Creates a new instance of Storage.
   * @param sql - The SQL storage instance to use for queries
   * @param storage - The Durable Object storage instance
   */
  constructor(storage) {
    this._migrationsArray = [];
    this.hasRanMigrations = false;
    this.raw = storage;
    this.sqlStorage = storage?.sql;
    if (storage) {
      this._migrations = new SQLSchemaMigrations({
        doStorage: storage,
        migrations: this._migrationsArray
      });
    }
  }
  /**
   * Executes a raw SQL query with optional parameters.
   * @param opts - Options containing the SQL query and optional parameters
   * @returns Promise resolving to a cursor containing the query results
   * @throws Error if the SQL execution fails
   */
  async executeRawQuery(opts) {
    const { sql, params } = opts;
    try {
      let cursor;
      if (params && params.length) {
        cursor = this.sqlStorage?.exec(sql, ...params);
      } else {
        cursor = this.sqlStorage?.exec(sql);
      }
      if (!cursor) {
        console.log("No cursor returned from query");
        return null;
      }
      return cursor;
    } catch (error) {
      console.error("SQL Execution Error:", error);
      throw error;
    }
  }
  /**
   * Execute SQL queries against the Agent's database
   * @template T Type of the returned rows
   * @param strings SQL query template strings
   * @param values Values to be inserted into the query
   * @returns Array of query results
   */
  sql(strings, ...values) {
    let query = "";
    try {
      query = strings.reduce((acc, str, i) => acc + str + (i < values.length ? "?" : ""), "");
      if (!this.sqlStorage) {
        throw new Error("No SQL storage provided");
      }
      return [...this.sqlStorage.exec(query, ...values)];
    } catch (e) {
      console.error(`failed to execute sql query: ${query}`, e);
      throw e;
    }
  }
  /**
   * Executes a SQL query and formats the results based on the specified options.
   * @param opts - Options containing the SQL query, parameters, and result format preference
   * @returns Promise resolving to either raw query results or formatted array
   */
  async query(sql, params, isRaw) {
    const cursor = await this.executeRawQuery({ sql, params });
    if (!cursor)
      return [];
    if (isRaw) {
      return {
        columns: cursor.columnNames,
        rows: Array.from(cursor.raw()),
        meta: {
          rows_read: cursor.rowsRead,
          rows_written: cursor.rowsWritten
        }
      };
    }
    return cursor.toArray();
  }
  async runMigrations() {
    if (this.hasRanMigrations)
      return;
    if (!this._migrations) {
      throw new Error("No migrations provided");
    }
    const response = await this._migrations.runAll();
    this.hasRanMigrations = true;
    return response;
  }
  async __studio(cmd) {
    const storage = this.raw;
    if (cmd.type === "query") {
      return this.query(cmd.statement, cmd.params);
    } else if (cmd.type === "transaction") {
      return storage.transaction(async () => {
        const results = [];
        for (const statement of cmd.statements) {
          results.push(await this.query(statement, cmd.params, true));
        }
        return results;
      });
    }
  }
};

// node_modules/cron-schedule/dist/utils.js
function extractDateElements(date) {
  return {
    second: date.getSeconds(),
    minute: date.getMinutes(),
    hour: date.getHours(),
    day: date.getDate(),
    month: date.getMonth(),
    weekday: date.getDay(),
    year: date.getFullYear()
  };
}
__name(extractDateElements, "extractDateElements");
function getDaysInMonth(year, month) {
  return new Date(year, month + 1, 0).getDate();
}
__name(getDaysInMonth, "getDaysInMonth");
function getDaysBetweenWeekdays(weekday1, weekday2) {
  if (weekday1 <= weekday2) {
    return weekday2 - weekday1;
  }
  return 6 - weekday1 + weekday2 + 1;
}
__name(getDaysBetweenWeekdays, "getDaysBetweenWeekdays");

// node_modules/cron-schedule/dist/cron.js
var Cron = class {
  static {
    __name(this, "Cron");
  }
  constructor({ seconds, minutes, hours, days, months, weekdays }) {
    if (!seconds || seconds.size === 0)
      throw new Error("There must be at least one allowed second.");
    if (!minutes || minutes.size === 0)
      throw new Error("There must be at least one allowed minute.");
    if (!hours || hours.size === 0)
      throw new Error("There must be at least one allowed hour.");
    if (!months || months.size === 0)
      throw new Error("There must be at least one allowed month.");
    if ((!weekdays || weekdays.size === 0) && (!days || days.size === 0))
      throw new Error("There must be at least one allowed day or weekday.");
    this.seconds = Array.from(seconds).sort((a, b) => a - b);
    this.minutes = Array.from(minutes).sort((a, b) => a - b);
    this.hours = Array.from(hours).sort((a, b) => a - b);
    this.days = Array.from(days).sort((a, b) => a - b);
    this.months = Array.from(months).sort((a, b) => a - b);
    this.weekdays = Array.from(weekdays).sort((a, b) => a - b);
    const validateData = /* @__PURE__ */ __name((name, data, constraint) => {
      if (data.some((x) => typeof x !== "number" || x % 1 !== 0 || x < constraint.min || x > constraint.max)) {
        throw new Error(`${name} must only consist of integers which are within the range of ${constraint.min} and ${constraint.max}`);
      }
    }, "validateData");
    validateData("seconds", this.seconds, { min: 0, max: 59 });
    validateData("minutes", this.minutes, { min: 0, max: 59 });
    validateData("hours", this.hours, { min: 0, max: 23 });
    validateData("days", this.days, { min: 1, max: 31 });
    validateData("months", this.months, { min: 0, max: 11 });
    validateData("weekdays", this.weekdays, { min: 0, max: 6 });
    this.reversed = {
      seconds: this.seconds.map((x) => x).reverse(),
      minutes: this.minutes.map((x) => x).reverse(),
      hours: this.hours.map((x) => x).reverse(),
      days: this.days.map((x) => x).reverse(),
      months: this.months.map((x) => x).reverse(),
      weekdays: this.weekdays.map((x) => x).reverse()
    };
  }
  /**
   * Find the next or previous hour, starting from the given start hour that matches the hour constraint.
   * startHour itself might also be allowed.
   */
  findAllowedHour(dir, startHour) {
    return dir === "next" ? this.hours.find((x) => x >= startHour) : this.reversed.hours.find((x) => x <= startHour);
  }
  /**
   * Find the next or previous minute, starting from the given start minute that matches the minute constraint.
   * startMinute itself might also be allowed.
   */
  findAllowedMinute(dir, startMinute) {
    return dir === "next" ? this.minutes.find((x) => x >= startMinute) : this.reversed.minutes.find((x) => x <= startMinute);
  }
  /**
   * Find the next or previous second, starting from the given start second that matches the second constraint.
   * startSecond itself IS NOT allowed.
   */
  findAllowedSecond(dir, startSecond) {
    return dir === "next" ? this.seconds.find((x) => x > startSecond) : this.reversed.seconds.find((x) => x < startSecond);
  }
  /**
   * Find the next or previous time, starting from the given start time that matches the hour, minute
   * and second constraints. startTime itself might also be allowed.
   */
  findAllowedTime(dir, startTime) {
    let hour = this.findAllowedHour(dir, startTime.hour);
    if (hour !== void 0) {
      if (hour === startTime.hour) {
        let minute = this.findAllowedMinute(dir, startTime.minute);
        if (minute !== void 0) {
          if (minute === startTime.minute) {
            const second = this.findAllowedSecond(dir, startTime.second);
            if (second !== void 0) {
              return { hour, minute, second };
            }
            minute = this.findAllowedMinute(dir, dir === "next" ? startTime.minute + 1 : startTime.minute - 1);
            if (minute !== void 0) {
              return {
                hour,
                minute,
                second: dir === "next" ? this.seconds[0] : this.reversed.seconds[0]
              };
            }
          } else {
            return {
              hour,
              minute,
              second: dir === "next" ? this.seconds[0] : this.reversed.seconds[0]
            };
          }
        }
        hour = this.findAllowedHour(dir, dir === "next" ? startTime.hour + 1 : startTime.hour - 1);
        if (hour !== void 0) {
          return {
            hour,
            minute: dir === "next" ? this.minutes[0] : this.reversed.minutes[0],
            second: dir === "next" ? this.seconds[0] : this.reversed.seconds[0]
          };
        }
      } else {
        return {
          hour,
          minute: dir === "next" ? this.minutes[0] : this.reversed.minutes[0],
          second: dir === "next" ? this.seconds[0] : this.reversed.seconds[0]
        };
      }
    }
    return void 0;
  }
  /**
   * Find the next or previous day in the given month, starting from the given startDay
   * that matches either the day or the weekday constraint. startDay itself might also be allowed.
   */
  findAllowedDayInMonth(dir, year, month, startDay) {
    var _a, _b;
    if (startDay < 1)
      throw new Error("startDay must not be smaller than 1.");
    const daysInMonth = getDaysInMonth(year, month);
    const daysRestricted = this.days.length !== 31;
    const weekdaysRestricted = this.weekdays.length !== 7;
    if (!daysRestricted && !weekdaysRestricted) {
      if (startDay > daysInMonth) {
        return dir === "next" ? void 0 : daysInMonth;
      }
      return startDay;
    }
    let allowedDayByDays;
    if (daysRestricted) {
      allowedDayByDays = dir === "next" ? this.days.find((x) => x >= startDay) : this.reversed.days.find((x) => x <= startDay);
      if (allowedDayByDays !== void 0 && allowedDayByDays > daysInMonth) {
        allowedDayByDays = void 0;
      }
    }
    let allowedDayByWeekdays;
    if (weekdaysRestricted) {
      const startWeekday = new Date(year, month, startDay).getDay();
      const nearestAllowedWeekday = dir === "next" ? (_a = this.weekdays.find((x) => x >= startWeekday)) !== null && _a !== void 0 ? _a : this.weekdays[0] : (_b = this.reversed.weekdays.find((x) => x <= startWeekday)) !== null && _b !== void 0 ? _b : this.reversed.weekdays[0];
      if (nearestAllowedWeekday !== void 0) {
        const daysBetweenWeekdays = dir === "next" ? getDaysBetweenWeekdays(startWeekday, nearestAllowedWeekday) : getDaysBetweenWeekdays(nearestAllowedWeekday, startWeekday);
        allowedDayByWeekdays = dir === "next" ? startDay + daysBetweenWeekdays : startDay - daysBetweenWeekdays;
        if (allowedDayByWeekdays > daysInMonth || allowedDayByWeekdays < 1) {
          allowedDayByWeekdays = void 0;
        }
      }
    }
    if (allowedDayByDays !== void 0 && allowedDayByWeekdays !== void 0) {
      return dir === "next" ? Math.min(allowedDayByDays, allowedDayByWeekdays) : Math.max(allowedDayByDays, allowedDayByWeekdays);
    }
    if (allowedDayByDays !== void 0) {
      return allowedDayByDays;
    }
    if (allowedDayByWeekdays !== void 0) {
      return allowedDayByWeekdays;
    }
    return void 0;
  }
  /** Gets the next date starting from the given start date or now. */
  getNextDate(startDate = /* @__PURE__ */ new Date()) {
    const startDateElements = extractDateElements(startDate);
    let minYear = startDateElements.year;
    let startIndexMonth = this.months.findIndex((x) => x >= startDateElements.month);
    if (startIndexMonth === -1) {
      startIndexMonth = 0;
      minYear++;
    }
    const maxIterations = this.months.length * 5;
    for (let i = 0; i < maxIterations; i++) {
      const year = minYear + Math.floor((startIndexMonth + i) / this.months.length);
      const month = this.months[(startIndexMonth + i) % this.months.length];
      const isStartMonth = year === startDateElements.year && month === startDateElements.month;
      let day = this.findAllowedDayInMonth("next", year, month, isStartMonth ? startDateElements.day : 1);
      let isStartDay = isStartMonth && day === startDateElements.day;
      if (day !== void 0 && isStartDay) {
        const nextTime = this.findAllowedTime("next", startDateElements);
        if (nextTime !== void 0) {
          return new Date(year, month, day, nextTime.hour, nextTime.minute, nextTime.second);
        }
        day = this.findAllowedDayInMonth("next", year, month, day + 1);
        isStartDay = false;
      }
      if (day !== void 0 && !isStartDay) {
        return new Date(year, month, day, this.hours[0], this.minutes[0], this.seconds[0]);
      }
    }
    throw new Error("No valid next date was found.");
  }
  /** Gets the specified amount of future dates starting from the given start date or now. */
  getNextDates(amount, startDate) {
    const dates = [];
    let nextDate;
    for (let i = 0; i < amount; i++) {
      nextDate = this.getNextDate(nextDate !== null && nextDate !== void 0 ? nextDate : startDate);
      dates.push(nextDate);
    }
    return dates;
  }
  /**
   * Get an ES6 compatible iterator which iterates over the next dates starting from startDate or now.
   * The iterator runs until the optional endDate is reached or forever.
   */
  *getNextDatesIterator(startDate, endDate) {
    let nextDate;
    while (true) {
      nextDate = this.getNextDate(nextDate !== null && nextDate !== void 0 ? nextDate : startDate);
      if (endDate && endDate.getTime() < nextDate.getTime()) {
        return;
      }
      yield nextDate;
    }
  }
  /** Gets the previous date starting from the given start date or now. */
  getPrevDate(startDate = /* @__PURE__ */ new Date()) {
    const startDateElements = extractDateElements(startDate);
    let maxYear = startDateElements.year;
    let startIndexMonth = this.reversed.months.findIndex((x) => x <= startDateElements.month);
    if (startIndexMonth === -1) {
      startIndexMonth = 0;
      maxYear--;
    }
    const maxIterations = this.reversed.months.length * 5;
    for (let i = 0; i < maxIterations; i++) {
      const year = maxYear - Math.floor((startIndexMonth + i) / this.reversed.months.length);
      const month = this.reversed.months[(startIndexMonth + i) % this.reversed.months.length];
      const isStartMonth = year === startDateElements.year && month === startDateElements.month;
      let day = this.findAllowedDayInMonth("prev", year, month, isStartMonth ? startDateElements.day : (
        // Start searching from the last day of the month.
        getDaysInMonth(year, month)
      ));
      let isStartDay = isStartMonth && day === startDateElements.day;
      if (day !== void 0 && isStartDay) {
        const prevTime = this.findAllowedTime("prev", startDateElements);
        if (prevTime !== void 0) {
          return new Date(year, month, day, prevTime.hour, prevTime.minute, prevTime.second);
        }
        if (day > 1) {
          day = this.findAllowedDayInMonth("prev", year, month, day - 1);
          isStartDay = false;
        }
      }
      if (day !== void 0 && !isStartDay) {
        return new Date(year, month, day, this.reversed.hours[0], this.reversed.minutes[0], this.reversed.seconds[0]);
      }
    }
    throw new Error("No valid previous date was found.");
  }
  /** Gets the specified amount of previous dates starting from the given start date or now. */
  getPrevDates(amount, startDate) {
    const dates = [];
    let prevDate;
    for (let i = 0; i < amount; i++) {
      prevDate = this.getPrevDate(prevDate !== null && prevDate !== void 0 ? prevDate : startDate);
      dates.push(prevDate);
    }
    return dates;
  }
  /**
   * Get an ES6 compatible iterator which iterates over the previous dates starting from startDate or now.
   * The iterator runs until the optional endDate is reached or forever.
   */
  *getPrevDatesIterator(startDate, endDate) {
    let prevDate;
    while (true) {
      prevDate = this.getPrevDate(prevDate !== null && prevDate !== void 0 ? prevDate : startDate);
      if (endDate && endDate.getTime() > prevDate.getTime()) {
        return;
      }
      yield prevDate;
    }
  }
  /** Returns true when there is a cron date at the given date. */
  matchDate(date) {
    const { second, minute, hour, day, month, weekday } = extractDateElements(date);
    if (this.seconds.indexOf(second) === -1 || this.minutes.indexOf(minute) === -1 || this.hours.indexOf(hour) === -1 || this.months.indexOf(month) === -1) {
      return false;
    }
    if (this.days.length !== 31 && this.weekdays.length !== 7) {
      return this.days.indexOf(day) !== -1 || this.weekdays.indexOf(weekday) !== -1;
    }
    return this.days.indexOf(day) !== -1 && this.weekdays.indexOf(weekday) !== -1;
  }
};

// node_modules/cron-schedule/dist/cron-parser.js
var secondConstraint = {
  min: 0,
  max: 59
};
var minuteConstraint = {
  min: 0,
  max: 59
};
var hourConstraint = {
  min: 0,
  max: 23
};
var dayConstraint = {
  min: 1,
  max: 31
};
var monthConstraint = {
  min: 1,
  max: 12,
  aliases: {
    jan: "1",
    feb: "2",
    mar: "3",
    apr: "4",
    may: "5",
    jun: "6",
    jul: "7",
    aug: "8",
    sep: "9",
    oct: "10",
    nov: "11",
    dec: "12"
  }
};
var weekdayConstraint = {
  min: 0,
  max: 7,
  aliases: {
    mon: "1",
    tue: "2",
    wed: "3",
    thu: "4",
    fri: "5",
    sat: "6",
    sun: "7"
  }
};
var timeNicknames = {
  "@yearly": "0 0 1 1 *",
  "@annually": "0 0 1 1 *",
  "@monthly": "0 0 1 * *",
  "@weekly": "0 0 * * 0",
  "@daily": "0 0 * * *",
  "@hourly": "0 * * * *",
  "@minutely": "* * * * *"
};
function parseElement(element, constraint) {
  const result = /* @__PURE__ */ new Set();
  if (element === "*") {
    for (let i = constraint.min; i <= constraint.max; i = i + 1) {
      result.add(i);
    }
    return result;
  }
  const listElements = element.split(",");
  if (listElements.length > 1) {
    for (const listElement of listElements) {
      const parsedListElement = parseElement(listElement, constraint);
      for (const x of parsedListElement) {
        result.add(x);
      }
    }
    return result;
  }
  const parseSingleElement = /* @__PURE__ */ __name((singleElement) => {
    var _a, _b;
    singleElement = (_b = (_a = constraint.aliases) === null || _a === void 0 ? void 0 : _a[singleElement.toLowerCase()]) !== null && _b !== void 0 ? _b : singleElement;
    const parsedElement = Number.parseInt(singleElement, 10);
    if (Number.isNaN(parsedElement)) {
      throw new Error(`Failed to parse ${element}: ${singleElement} is NaN.`);
    }
    if (parsedElement < constraint.min || parsedElement > constraint.max) {
      throw new Error(`Failed to parse ${element}: ${singleElement} is outside of constraint range of ${constraint.min} - ${constraint.max}.`);
    }
    return parsedElement;
  }, "parseSingleElement");
  const rangeSegments = /^(([0-9a-zA-Z]+)-([0-9a-zA-Z]+)|\*)(\/([0-9]+))?$/.exec(element);
  if (rangeSegments === null) {
    result.add(parseSingleElement(element));
    return result;
  }
  let parsedStart = rangeSegments[1] === "*" ? constraint.min : parseSingleElement(rangeSegments[2]);
  const parsedEnd = rangeSegments[1] === "*" ? constraint.max : parseSingleElement(rangeSegments[3]);
  if (constraint === weekdayConstraint && parsedStart === 7 && // this check ensures that sun-sun is not incorrectly parsed as [0,1,2,3,4,5,6]
  parsedEnd !== 7) {
    parsedStart = 0;
  }
  if (parsedStart > parsedEnd) {
    throw new Error(`Failed to parse ${element}: Invalid range (start: ${parsedStart}, end: ${parsedEnd}).`);
  }
  const step = rangeSegments[5];
  let parsedStep = 1;
  if (step !== void 0) {
    parsedStep = Number.parseInt(step, 10);
    if (Number.isNaN(parsedStep)) {
      throw new Error(`Failed to parse step: ${step} is NaN.`);
    }
    if (parsedStep < 1) {
      throw new Error(`Failed to parse step: Expected ${step} to be greater than 0.`);
    }
  }
  for (let i = parsedStart; i <= parsedEnd; i = i + parsedStep) {
    result.add(i);
  }
  return result;
}
__name(parseElement, "parseElement");
function parseCronExpression(cronExpression) {
  var _a;
  if (typeof cronExpression !== "string") {
    throw new TypeError("Invalid cron expression: must be of type string.");
  }
  cronExpression = (_a = timeNicknames[cronExpression.toLowerCase()]) !== null && _a !== void 0 ? _a : cronExpression;
  const elements = cronExpression.split(" ").filter((elem) => elem.length > 0);
  if (elements.length < 5 || elements.length > 6) {
    throw new Error("Invalid cron expression: expected 5 or 6 elements.");
  }
  const rawSeconds = elements.length === 6 ? elements[0] : "0";
  const rawMinutes = elements.length === 6 ? elements[1] : elements[0];
  const rawHours = elements.length === 6 ? elements[2] : elements[1];
  const rawDays = elements.length === 6 ? elements[3] : elements[2];
  const rawMonths = elements.length === 6 ? elements[4] : elements[3];
  const rawWeekdays = elements.length === 6 ? elements[5] : elements[4];
  return new Cron({
    seconds: parseElement(rawSeconds, secondConstraint),
    minutes: parseElement(rawMinutes, minuteConstraint),
    hours: parseElement(rawHours, hourConstraint),
    days: parseElement(rawDays, dayConstraint),
    // months in cron are indexed by 1, but Cron expects indexes by 0, so we need to reduce all set values by one.
    months: new Set(Array.from(parseElement(rawMonths, monthConstraint)).map((x) => x - 1)),
    weekdays: new Set(Array.from(parseElement(rawWeekdays, weekdayConstraint)).map((x) => x % 7))
  });
}
__name(parseCronExpression, "parseCronExpression");

// node_modules/nanoid/url-alphabet/index.js
var urlAlphabet = "useandom-26T198340PX75pxJACKVERYMINDBUSHWOLF_GQZbfghjklqvwyzrict";

// node_modules/nanoid/index.browser.js
var nanoid = /* @__PURE__ */ __name((size = 21) => {
  let id = "";
  let bytes = crypto.getRandomValues(new Uint8Array(size |= 0));
  while (size--) {
    id += urlAlphabet[bytes[size] & 63];
  }
  return id;
}, "nanoid");

// node_modules/@cloudflare/actors/dist/alarms/src/index.js
function getNextCronTime(cron) {
  const interval = parseCronExpression(cron);
  return interval.getNextDate();
}
__name(getNextCronTime, "getNextCronTime");
var Alarms = class {
  static {
    __name(this, "Alarms");
  }
  constructor(ctx, parent) {
    this.alarm = async (alarmInfo) => {
      const now = Math.floor(Date.now() / 1e3);
      const result = this.sql`
          SELECT *, COALESCE(identifier, 'default') as identifier FROM _actor_alarms WHERE time <= ${now}
        `;
      for (const row of result || []) {
        const callback = this.parent[row.callback];
        if (!callback) {
          console.error(`callback ${row.callback} not found`);
          continue;
        }
        try {
          const identifier = row.identifier || "default";
          this.parent.setName(identifier);
        } catch (error) {
          console.error(`error setting identifier`, error);
        }
        try {
          await callback.bind(this.parent)(JSON.parse(row.payload), row);
        } catch (e) {
          console.error(`error executing callback "${row.callback}"`, e);
        }
        if (row.type === "cron") {
          const nextExecutionTime = getNextCronTime(row.cron);
          const nextTimestamp = Math.floor(nextExecutionTime.getTime() / 1e3);
          this.sql`
              UPDATE _actor_alarms SET time = ${nextTimestamp} WHERE id = ${row.id}
            `;
        } else {
          this.sql`
              DELETE FROM _actor_alarms WHERE id = ${row.id}
            `;
        }
      }
      await this._scheduleNextAlarm();
    };
    this.storage = ctx?.storage;
    this.parent = parent;
    void ctx?.blockConcurrencyWhile(async () => {
      return this._tryCatch(async () => {
        ctx?.storage.sql.exec(`
                CREATE TABLE IF NOT EXISTS _actor_alarms (
                    id TEXT PRIMARY KEY NOT NULL DEFAULT (randomblob(9)),
                    callback TEXT,
                    payload TEXT,
                    type TEXT NOT NULL CHECK(type IN ('scheduled', 'delayed', 'cron')),
                    time INTEGER,
                    delayInSeconds INTEGER,
                    cron TEXT,
                    created_at INTEGER DEFAULT (unixepoch())
                )
            `);
        try {
          ctx?.storage.sql.exec(`SELECT identifier FROM _actor_alarms LIMIT 1`);
        } catch (error) {
          try {
            ctx?.storage.sql.exec(`ALTER TABLE _actor_alarms ADD COLUMN identifier TEXT DEFAULT 'default'`);
          } catch (addError) {
            console.error("Failed to add identifier column:", addError);
          }
        }
        await this.alarm();
      });
    });
  }
  /**
   * Schedule a task to be executed in the future
   * @template T Type of the payload data
   * @param when When to execute the task (Date, seconds delay, or cron expression)
   * @param callback Name of the method to call
   * @param payload Data to pass to the callback
   * @returns Schedule object representing the scheduled task
   */
  async schedule(when, callback, payload) {
    const id = nanoid(9);
    if (typeof callback !== "string") {
      throw new Error("Callback must be a string");
    }
    if (typeof this.parent[callback] !== "function") {
      throw new Error(`this.parent.${callback} is not a function`);
    }
    if (when instanceof Date) {
      const timestamp = Math.floor(when.getTime() / 1e3);
      this.sql`
            INSERT OR REPLACE INTO _actor_alarms (id, callback, payload, type, time, identifier)
            VALUES (${id}, ${callback}, ${JSON.stringify(payload)}, 'scheduled', ${timestamp}, ${this.actorName ?? "default"})
          `;
      await this._scheduleNextAlarm();
      return {
        id,
        callback,
        payload,
        time: timestamp,
        type: "scheduled",
        identifier: this.actorName ?? "default"
      };
    }
    if (typeof when === "number") {
      const time = new Date(Date.now() + when * 1e3);
      const timestamp = Math.floor(time.getTime() / 1e3);
      this.sql`
            INSERT OR REPLACE INTO _actor_alarms (id, callback, payload, type, delayInSeconds, time, identifier)
            VALUES (${id}, ${callback}, ${JSON.stringify(payload)}, 'delayed', ${when}, ${timestamp}, ${this.actorName ?? "default"})
          `;
      await this._scheduleNextAlarm();
      return {
        id,
        callback,
        payload,
        delayInSeconds: when,
        time: timestamp,
        type: "delayed",
        identifier: this.actorName ?? "default"
      };
    }
    if (typeof when === "string") {
      const nextExecutionTime = getNextCronTime(when);
      const timestamp = Math.floor(nextExecutionTime.getTime() / 1e3);
      this.sql`
            INSERT OR REPLACE INTO _actor_alarms (id, callback, payload, type, cron, time, identifier)
            VALUES (${id}, ${callback}, ${JSON.stringify(payload)}, 'cron', ${when}, ${timestamp}, ${this.actorName ?? "default"})
          `;
      await this._scheduleNextAlarm();
      return {
        id,
        callback,
        payload,
        cron: when,
        time: timestamp,
        type: "cron",
        identifier: this.actorName ?? "default"
      };
    }
    throw new Error("Invalid schedule type");
  }
  /**
   * Get a scheduled task by ID
   * @template T Type of the payload data
   * @param id ID of the scheduled task
   * @returns The Schedule object or undefined if not found
   */
  async getSchedule(id) {
    const result = this.sql`
          SELECT * FROM _actor_alarms WHERE id = ${id}
        `;
    if (!result) {
      console.error(`schedule ${id} not found`);
      return void 0;
    }
    return { ...result[0], payload: JSON.parse(result[0].payload) };
  }
  /**
   * Get scheduled tasks matching the given criteria
   * @template T Type of the payload data
   * @param criteria Criteria to filter schedules
   * @returns Array of matching Schedule objects
   */
  getSchedules(criteria = {}) {
    let query = "SELECT * FROM _actor_alarms WHERE 1=1";
    const params = [];
    if (criteria.id) {
      query += " AND id = ?";
      params.push(criteria.id);
    }
    if (criteria.type) {
      query += " AND type = ?";
      params.push(criteria.type);
    }
    if (criteria.timeRange) {
      query += " AND time >= ? AND time <= ?";
      const start = criteria.timeRange.start || /* @__PURE__ */ new Date(0);
      const end = criteria.timeRange.end || /* @__PURE__ */ new Date(999999999999999);
      params.push(Math.floor(start.getTime() / 1e3), Math.floor(end.getTime() / 1e3));
    }
    if (!this.storage?.sql) {
      return [];
    }
    const result = this.storage.sql.exec(query, ...params).toArray().map((row) => ({
      ...row,
      payload: JSON.parse(row.payload)
    }));
    return result;
  }
  /**
   * Cancel a scheduled task
   * @param id ID of the task to cancel
   * @returns true if the task was cancelled, false otherwise
   */
  async cancelSchedule(id) {
    this.sql`DELETE FROM _actor_alarms WHERE id = ${id}`;
    await this._scheduleNextAlarm();
    return true;
  }
  async _scheduleNextAlarm() {
    const result = this.sql`
          SELECT time, COALESCE(identifier, 'default') as identifier FROM _actor_alarms 
          WHERE time > ${Math.floor(Date.now() / 1e3)}
          ORDER BY time ASC 
          LIMIT 1
        `;
    if (!result || !this.storage)
      return;
    if (result.length > 0 && "time" in result[0]) {
      const nextTime = result[0].time * 1e3;
      await this.storage.setAlarm(nextTime);
    }
  }
  /**
   * Execute SQL queries against the Agent's database
   * @template T Type of the returned rows
   * @param strings SQL query template strings
   * @param values Values to be inserted into the query
   * @returns Array of query results
   */
  sql(strings, ...values) {
    let query = "";
    try {
      query = strings.reduce((acc, str, i) => acc + str + (i < values.length ? "?" : ""), "");
      if (!this.storage) {
        throw new Error("Storage not initialized");
      }
      return [...this.storage.sql.exec(query, ...values)];
    } catch (e) {
      console.error(`failed to execute sql query: ${query}`, e);
      throw e;
    }
  }
  async _tryCatch(fn) {
    try {
      return await fn();
    } catch (e) {
      throw e;
    }
  }
};

// node_modules/@cloudflare/actors/dist/sockets/src/index.js
var Sockets = class {
  static {
    __name(this, "Sockets");
  }
  constructor(ctx, parent) {
    this.connections = /* @__PURE__ */ new Map();
    this.context = ctx;
    this.parent = parent;
    if (ctx) {
      const webSockets = ctx.getWebSockets();
      this.connections = /* @__PURE__ */ new Map();
      webSockets.forEach((socket) => {
        const attachment = socket.deserializeAttachment?.() || {};
        const connectionId = attachment.connectionId || crypto.randomUUID();
        this.connections.set(connectionId, socket);
      });
    }
  }
  message(message, to, exclude) {
    for (const [id, socket] of this.connections.entries()) {
      if (exclude?.includes(id) || exclude?.includes(socket)) {
        continue;
      }
      if (to === "*" || !to?.length || to.includes(id) || to.includes(socket)) {
        socket.send(message);
      }
    }
  }
  async webSocketMessage(ws, message) {
  }
  async webSocketClose(ws, code) {
    for (const [id, socket] of this.connections.entries()) {
      if (socket === ws) {
        this.connections.delete(id);
        break;
      }
    }
    ws.close(code, "Durable Object is closing WebSocket");
  }
  acceptWebSocket(request) {
    const webSocketPair = new WebSocketPair();
    const [client, server] = Object.values(webSocketPair);
    const url = new URL(request.url);
    const params = url.searchParams;
    const queryParams = {};
    params.forEach((value, key) => {
      queryParams[key] = value;
    });
    const connectionId = queryParams.id || crypto.randomUUID();
    if (!queryParams.id) {
      queryParams.id = connectionId;
    }
    if (server.serializeAttachment) {
      server.serializeAttachment({
        connectionId,
        queryParams
      });
    }
    this.connections.set(connectionId, server);
    this.context?.acceptWebSocket(server);
    return { client, server };
  }
};

// node_modules/@cloudflare/actors/dist/core/src/persist.js
var PERSISTED_PROPERTIES = /* @__PURE__ */ Symbol("PERSISTED_PROPERTIES");
var PERSISTED_VALUES = /* @__PURE__ */ Symbol("PERSISTED_VALUES");
var IS_PROXIED = /* @__PURE__ */ Symbol("IS_PROXIED");
function createDeepProxy(value, instance, propertyKey, triggerPersist) {
  if (value === null || value === void 0 || typeof value !== "object" || typeof value === "function") {
    return value;
  }
  try {
    if (value[IS_PROXIED] === true) {
      return value;
    }
  } catch (e) {
  }
  if (value instanceof Date || value instanceof RegExp || value instanceof Error || value instanceof ArrayBuffer || ArrayBuffer.isView(value)) {
    return value;
  }
  const proxy = new Proxy(value, {
    get(target, key) {
      if (key === IS_PROXIED)
        return true;
      if (typeof key === "symbol" || key === "toString" || key === "valueOf" || key === "constructor" || key === "toJSON") {
        return Reflect.get(target, key);
      }
      try {
        if (!Reflect.has(target, key)) {
          const newObj = {};
          Reflect.set(target, key, newObj);
          return createDeepProxy(newObj, instance, propertyKey, triggerPersist);
        }
        const prop = Reflect.get(target, key);
        if ((prop === null || prop === void 0) && typeof key === "string" && !key.startsWith("_") && key !== "length") {
          const newObj = {};
          Reflect.set(target, key, newObj);
          return createDeepProxy(newObj, instance, propertyKey, triggerPersist);
        }
        if (Array.isArray(target) && typeof prop === "function") {
          const mutatingArrayMethods = ["push", "pop", "shift", "unshift", "splice", "sort", "reverse", "fill"];
          if (mutatingArrayMethods.includes(key)) {
            return function(...args) {
              const result = prop.apply(target, args);
              triggerPersist();
              return result;
            };
          }
        }
        if ((target instanceof Map || target instanceof Set) && typeof prop === "function") {
          const mutatingCollectionMethods = ["set", "delete", "clear", "add"];
          if (mutatingCollectionMethods.includes(key)) {
            return function(...args) {
              const result = prop.apply(target, args);
              triggerPersist();
              return result;
            };
          }
        }
        if (prop !== null && typeof prop === "object" && !Object.isFrozen(prop)) {
          return createDeepProxy(prop, instance, propertyKey, triggerPersist);
        }
        return prop;
      } catch (e) {
        console.error(`Error accessing property ${String(key)}:`, e);
        const newObj = {};
        Reflect.set(target, key, newObj);
        return createDeepProxy(newObj, instance, propertyKey, triggerPersist);
      }
    },
    set(target, key, newValue) {
      if (typeof key === "symbol") {
        Reflect.set(target, key, newValue);
        return true;
      }
      try {
        const currentValue = Reflect.get(target, key);
        if (currentValue !== null && typeof currentValue === "object" && newValue !== null && typeof newValue === "object" && !Array.isArray(currentValue) && !Array.isArray(newValue)) {
          Object.assign(currentValue, newValue);
        } else if (newValue !== null && typeof newValue === "object" && !Object.isFrozen(newValue)) {
          const proxiedValue = createDeepProxy(newValue, instance, propertyKey, triggerPersist);
          Reflect.set(target, key, proxiedValue);
        } else {
          Reflect.set(target, key, newValue);
        }
        triggerPersist();
        return true;
      } catch (e) {
        const error = e;
        console.error(`Error setting property ${String(key)}:`, error);
        try {
          if (error.message && error.message.includes("Cannot create property")) {
            const emptyObj = {};
            Reflect.set(target, key, createDeepProxy(emptyObj, instance, propertyKey, triggerPersist));
            return true;
          }
        } catch (recoveryErr) {
          console.error("Error during recovery attempt:", recoveryErr);
        }
        return false;
      }
    },
    deleteProperty(target, key) {
      try {
        if (Reflect.has(target, key)) {
          Reflect.deleteProperty(target, key);
          triggerPersist();
        }
        return true;
      } catch (e) {
        console.error(`Error deleting property ${String(key)}:`, e);
        return false;
      }
    }
  });
  return proxy;
}
__name(createDeepProxy, "createDeepProxy");
async function initializePersistedProperties(instance) {
  if (!instance.storage?.raw)
    return;
  try {
    await instance.storage.__studio({
      type: "query",
      statement: "CREATE TABLE IF NOT EXISTS _actor_persist (property TEXT PRIMARY KEY, value TEXT)"
    });
    const constructor = instance.constructor;
    const persistedProps = constructor[PERSISTED_PROPERTIES];
    if (!persistedProps || persistedProps.size === 0)
      return;
    if (!instance[PERSISTED_VALUES]) {
      instance[PERSISTED_VALUES] = /* @__PURE__ */ new Map();
    }
    const results = await instance.storage.__studio({
      type: "query",
      statement: "SELECT property, value FROM _actor_persist"
    });
    for (const row of results) {
      if (persistedProps.has(row.property)) {
        try {
          let ensureObjectStructure = function(target, template) {
            if (target === null || typeof target !== "object" || template === null || typeof template !== "object") {
              return;
            }
            for (const key in template) {
              if (template[key] !== null && typeof template[key] === "object") {
                if (!target[key] || typeof target[key] !== "object") {
                  target[key] = Array.isArray(template[key]) ? [] : {};
                }
                ensureObjectStructure(target[key], template[key]);
              }
            }
          };
          __name(ensureObjectStructure, "ensureObjectStructure");
          let parsedValue;
          try {
            parsedValue = safeParse(row.value);
            if (parsedValue && parsedValue.__error === "Serialization failed") {
              console.warn(`Property ${row.property} had serialization issues: ${parsedValue.value}`);
              parsedValue = typeof parsedValue.value === "string" ? parsedValue.value : {};
            }
            const initialValue = instance[row.property];
            if (initialValue !== void 0 && typeof initialValue === "object" && initialValue !== null) {
              if (typeof parsedValue !== "object" || parsedValue === null) {
                console.warn(`Property ${row.property} type mismatch: expected object, got ${typeof parsedValue}. Resetting to initial structure.`);
                parsedValue = structuredClone(initialValue);
              } else {
                ensureObjectStructure(parsedValue, initialValue);
              }
            }
          } catch (parseErr) {
            console.error(`Failed to parse persisted value for ${row.property}:`, parseErr);
            parsedValue = {};
          }
          const triggerPersist = /* @__PURE__ */ __name(() => {
            const currentValue = instance[PERSISTED_VALUES].get(row.property);
            if (instance.storage?.raw) {
              instance._persistProperty(row.property, currentValue).catch((err) => {
                console.error(`Failed to persist property ${row.property}:`, err);
              });
            }
          }, "triggerPersist");
          const proxiedValue = parsedValue !== null && typeof parsedValue === "object" ? createDeepProxy(parsedValue, instance, row.property, triggerPersist) : parsedValue;
          instance[PERSISTED_VALUES].set(row.property, proxiedValue);
        } catch (err) {
          console.error(`Failed to process persisted value for ${row.property}:`, err);
          instance[PERSISTED_VALUES].set(row.property, {});
        }
      }
    }
  } catch (err) {
    console.error("Error initializing persisted properties:", err);
  }
}
__name(initializePersistedProperties, "initializePersistedProperties");
function safeStringify(obj) {
  const seen = /* @__PURE__ */ new WeakSet();
  return JSON.stringify(obj, (key, value) => {
    if (value instanceof Date) {
      return { __type: "Date", value: value.toISOString() };
    }
    if (value instanceof RegExp) {
      return { __type: "RegExp", source: value.source, flags: value.flags };
    }
    if (value instanceof Error) {
      return { __type: "Error", message: value.message, stack: value.stack };
    }
    if (typeof value === "object" && value !== null) {
      if (seen.has(value)) {
        return "[Circular]";
      }
      seen.add(value);
    }
    return value;
  });
}
__name(safeStringify, "safeStringify");
function safeParse(json) {
  return JSON.parse(json, (key, value) => {
    if (value && typeof value === "object" && value.__type) {
      switch (value.__type) {
        case "Date":
          return new Date(value.value);
        case "RegExp":
          return new RegExp(value.source, value.flags);
        case "Error":
          const error = new Error(value.message);
          error.stack = value.stack;
          return error;
      }
    }
    return value;
  });
}
__name(safeParse, "safeParse");
async function persistProperty(instance, propertyKey, value) {
  if (!instance.storage?.raw)
    return;
  try {
    let rawValue = value;
    let serializedValue;
    try {
      serializedValue = safeStringify(rawValue);
    } catch (jsonErr) {
      console.error(`Failed to serialize property ${propertyKey}:`, jsonErr);
      serializedValue = JSON.stringify({ __error: "Serialization failed", value: String(rawValue) });
    }
    await instance.storage.__studio({
      type: "query",
      statement: "INSERT INTO _actor_persist (property, value) VALUES (?, ?) ON CONFLICT(property) DO UPDATE SET value = ?",
      params: [propertyKey, serializedValue, serializedValue]
    });
    if (typeof instance.onPersist === "function") {
      try {
        await instance.onPersist(propertyKey, value);
      } catch (hookErr) {
        console.error(`Error in onPersist hook for property ${propertyKey}:`, hookErr);
      }
    }
  } catch (err) {
    console.error(`Error persisting property ${propertyKey}:`, err);
    throw err;
  }
}
__name(persistProperty, "persistProperty");

// node_modules/@cloudflare/actors/dist/core/src/index.js
var DEFAULT_ACTOR_NAME = "default";
var TRACKING_ACTOR_NAME = "_cf_actors";
var Actor = class extends DurableObject {
  static {
    __name(this, "Actor");
  }
  get name() {
    return this._name;
  }
  __studio(_) {
    return this.storage.__studio(_);
  }
  /**
   * Set the identifier for the actor as named by the client
   * @param id The identifier to set
   */
  async setName(id) {
    this.identifier = id;
    this._name = id;
    this._setNameCalled = true;
    this.alarms.actorName = this.identifier;
    if (!this._onInitCalled) {
      this._onInitCalled = true;
      await this.onInit();
    }
  }
  /**
   * Static method to extract an ID from a request URL. Default response "default".
   * @param request - The incoming request
   * @returns The name string value defined by the client application to reference an instance
   */
  static async nameFromRequest(request) {
    return DEFAULT_ACTOR_NAME;
  }
  /**
   * Static method to get an actor instance by ID
   * @param id - The ID of the actor to get
   * @returns The actor instance
   */
  static get(id) {
    const stub = getActor(this, id);
    stub.setName(id);
    return stub;
  }
  /**
   * Creates a new instance of Actor.
   * @param ctx - The DurableObjectState for this actor
   * @param env - The environment object containing bindings and configuration
   */
  constructor(ctx, env2) {
    if (ctx && env2) {
      super(ctx, env2);
    } else {
      super();
    }
    this._onInitCalled = false;
    this._setNameCalled = false;
    if (ctx && env2) {
      this.storage = new Storage(ctx.storage);
      this.alarms = new Alarms(ctx, this);
      this.sockets = new Sockets(ctx, this);
      this[PERSISTED_VALUES] = /* @__PURE__ */ new Map();
      ctx.blockConcurrencyWhile(async () => {
        await this._initializePersistedProperties();
      });
    } else {
      this.storage = new Storage(void 0);
      this.alarms = new Alarms(void 0, this);
      this.sockets = new Sockets(void 0, this);
      this[PERSISTED_VALUES] = /* @__PURE__ */ new Map();
    }
    if (!this.identifier) {
      this.identifier = DEFAULT_ACTOR_NAME;
    }
    if (!this.name) {
      this._name = DEFAULT_ACTOR_NAME;
    }
  }
  /**
   * Initializes the persisted properties table and loads any stored values.
   * This is called during construction to ensure properties are loaded before any code uses them.
   * @private
   */
  async _initializePersistedProperties() {
    await initializePersistedProperties(this);
  }
  /**
   * Waits for setName to be called before proceeding with request handling.
   * This ensures that onRequest has access to the correct identifier.
   * @private
   */
  async _waitForSetName() {
    const timeout = 5e3;
    const startTime = Date.now();
    while (!this._setNameCalled) {
      const elapsed = Date.now() - startTime;
      if (elapsed > timeout) {
        throw new Error(`setName() was not called within ${timeout}ms. Actor may not be properly initialized.`);
      }
      await scheduler.wait(0);
    }
  }
  /**
   * Persists a property value to the Durable Object storage.
   * @param propertyKey The name of the property to persist
   * @param value The value to persist
   * @private
   */
  async _persistProperty(propertyKey, value) {
    await persistProperty(this, propertyKey, value);
  }
  /**
   * Abstract method that must be implemented by derived classes to handle incoming requests.
   * @param request - The incoming request to handle
   * @returns A Promise that resolves to a Response
   */
  async fetch(request) {
    const config = this.constructor.configuration(request);
    const url = new URL(request.url);
    const upgradePath = config?.sockets?.upgradePath ?? "/ws";
    if (url.pathname === upgradePath || url.pathname.startsWith(`${upgradePath}/`)) {
      const shouldUpgrade = this.shouldUpgradeSocket(request);
      if (shouldUpgrade) {
        return Promise.resolve(this.onWebSocketUpgrade(request));
      }
    }
    if (config?.sockets?.autoResponse) {
      this.ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(config.sockets.autoResponse.ping, config.sockets.autoResponse.pong));
    }
    if (!this._setNameCalled) {
      try {
        await this._waitForSetName();
      } catch (error) {
        console.error("Failed to wait for setName:", error);
        return new Response("Actor initialization timeout", { status: 503 });
      }
    }
    return this.onRequest(request);
  }
  /**
   * Lifecycle method that is called when the actor is initialized.
   * @protected
   */
  async onInit() {
  }
  /**
   * Lifecycle method that is called when the actor is notified of an alarm.
   * @protected
   * @param alarmInfo - Information about the alarm that was triggered
   */
  async onAlarm(alarmInfo) {
  }
  /**
   * Hook that is called whenever a @Persist decorated property is stored in the database.
   * Override this method to listen to persistence events.
   * @param key The property key that was persisted
   * @param value The value that was persisted
   */
  onPersist(key, value) {
  }
  onRequest(request) {
    return Promise.resolve(new Response("Not Found", { status: 404 }));
  }
  shouldUpgradeSocket(request) {
    return false;
  }
  // Only need to override if you want to handle the socket upgrade yourself.
  // Otherwise this is all handled for you automatically.
  onWebSocketUpgrade(request) {
    const { client, server } = this.sockets.acceptWebSocket(request);
    const response = new Response(null, {
      status: 101,
      webSocket: client
    });
    Promise.resolve().then(() => {
      this.onWebSocketConnect(server, request);
    });
    return response;
  }
  onWebSocketConnect(ws, request) {
  }
  onWebSocketDisconnect(ws) {
  }
  onWebSocketMessage(ws, message) {
  }
  async webSocketMessage(ws, message) {
    this.sockets.webSocketMessage(ws, message);
    this.onWebSocketMessage(ws, message);
  }
  async webSocketClose(ws, code) {
    this.sockets.webSocketClose(ws, code);
    this.onWebSocketDisconnect(ws);
  }
  async alarm(alarmInfo) {
    await this.onAlarm(alarmInfo);
    if (this.alarms) {
      return this.alarms.alarm(alarmInfo);
    }
    return;
  }
  /**
   * Execute SQL queries against the Agent's database
   * @template T Type of the returned rows
   * @param strings SQL query template strings
   * @param values Values to be inserted into the query
   * @returns Array of query results
   */
  sql(strings, ...values) {
    let query = "";
    try {
      query = strings.reduce((acc, str, i) => acc + str + (i < values.length ? "?" : ""), "");
      return [...this.ctx.storage.sql.exec(query, ...values)];
    } catch (e) {
      console.error(`failed to execute sql query: ${query}`, e);
      throw e;
    }
  }
  /**
   * Tracks the last access time of an actor instance.
   * @param idString The identifier of the actor instance to track.
   */
  async track(idString) {
    if (TRACKING_ACTOR_NAME === idString) {
      throw new Error(`Cannot track instance with same name as tracking instance, change value to differ from "${TRACKING_ACTOR_NAME}"`);
    }
    const trackingStub = getActor(this.constructor, TRACKING_ACTOR_NAME);
    const currentDateTime = (/* @__PURE__ */ new Date()).toISOString();
    await trackingStub.__studio({ type: "query", statement: "CREATE TABLE IF NOT EXISTS actors (identifier TEXT PRIMARY KEY, last_accessed TEXT)" });
    await trackingStub.__studio({ type: "query", statement: `INSERT INTO actors (identifier, last_accessed) VALUES (?, ?) ON CONFLICT(identifier) DO UPDATE SET last_accessed = ?`, params: [idString, currentDateTime, currentDateTime] });
  }
  /**
   * Destroy the Actor by removing all actor library specific tables and state
   * that is associated with the actor.
   * @param _ - Optional configuration object
   * @param _.trackingInstance - Optional tracking instance name
   * @param _.forceEviction - When true, forces eviction of the actor from the cache
   * @throws Will throw an exception when forceEviction is true
   */
  async destroy(_) {
    if (this.name) {
      try {
        const trackerActor = getActor(this.constructor, TRACKING_ACTOR_NAME);
        if (trackerActor) {
          await trackerActor.sql`DELETE FROM actors WHERE identifier = ${this.name};`;
        }
      } catch (e) {
        console.error(`Failed to delete actor from tracking instance: ${e instanceof Error ? e.message : "Unknown error"}`);
      }
    }
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
    if (_?.forceEviction) {
      this.ctx.abort("destroyed");
    }
  }
};
Actor.configuration = (request) => {
  return {
    locationHint: void 0,
    sockets: {
      upgradePath: "/ws"
    }
  };
};
function getActor(ActorClass, id) {
  const className = ActorClass.name;
  const envObj = env;
  const locationHint = ActorClass.configuration().locationHint;
  const bindingName = Object.keys(envObj).find((key) => {
    const binding = env.__DURABLE_OBJECT_BINDINGS?.[key];
    return key === className || binding?.class_name === className;
  });
  if (!bindingName) {
    throw new Error(`No Durable Object binding found for actor class ${className}. Check update your wrangler.jsonc to match the binding "name" and "class_name" to be the same as the class name.`);
  }
  const namespace = envObj[bindingName];
  const stub = namespace.getByName(id, { locationHint });
  stub.setName(id);
  return stub;
}
__name(getActor, "getActor");

// src/a2a/dndSchema.ts
var DND_CONTEXT_MIME = "application/vnd.arcane.dnd-context+json";
var EQUOL_ROLL_RESULT_MIME = "application/vnd.arcane.roll-result+json";
var EXT_SHARED_CAMPAIGN_STATE_URI = "urn:arcane-dice:ext:shared-campaign-state:v1";
var EXT_ATTESTED_DICE_ROLL_URI = "urn:arcane-dice:ext:attested-dice-roll:v1";
var EXT_HITL_CHECK_PROMPT_URI = "urn:arcane-dice:ext:hitl-check-prompt:v1";
function buildArcaneDiceAgentCard(origin) {
  const normalizedOrigin = origin.replace(/\/$/, "");
  const rpcUrl = `${normalizedOrigin}/a2a`;
  return {
    name: "Arcane Dice Internal Table Agent",
    description: "Embedded D&D 5e tabletop orchestrator for attested 3D physics rolls, Difficulty Class setup, shared campaign scene state, 18-skill SRD mechanics lookup, and multi-turn input-required A2A handoff with Equol (\u0627\u06CC\u06A9\u0648\u0644).",
    version: "1.1.0",
    protocolVersion: "1.0",
    url: rpcUrl,
    supportedInterfaces: [
      {
        url: rpcUrl,
        protocolBinding: "JSONRPC",
        protocolVersion: "1.0"
      }
    ],
    provider: {
      organization: "Arcane Dice",
      url: normalizedOrigin
    },
    capabilities: {
      streaming: true,
      pushNotifications: false,
      stateTransitionHistory: true,
      extendedAgentCard: false,
      extensions: [
        {
          uri: EXT_SHARED_CAMPAIGN_STATE_URI,
          description: "Synchronizes D&D campaign title, location, scene tone, active NPCs, and narrative beats.",
          required: false
        },
        {
          uri: EXT_ATTESTED_DICE_ROLL_URI,
          description: "Attaches SHA-256 provenance digests and physics/fallback source flags to every tabletop roll.",
          required: false
        },
        {
          uri: EXT_HITL_CHECK_PROMPT_URI,
          description: "Supports A2A input-required multi-turn pauses while a human player rolls 3D dice on the tabletop.",
          required: false
        }
      ]
    },
    defaultInputModes: ["text/plain", "application/json", DND_CONTEXT_MIME],
    defaultOutputModes: ["text/plain", "application/json", DND_CONTEXT_MIME, EQUOL_ROLL_RESULT_MIME],
    skills: [
      {
        id: "dnd-table-context",
        name: "Read Live D&D Table Context",
        description: "Returns the live tabletop state including active dice, Difficulty Class, resolved 5e skill/ability, modifiers, Advantage/Disadvantage, Guidance (+1d4), attested roll provenance, and shared scene state.",
        tags: ["dnd", "5e", "tabletop", "context", "dice", "equol"],
        examples: [
          "What is the current Difficulty Class, scene state, and last attested roll?",
          "Get tabletop context for storytelling narration."
        ]
      },
      {
        id: "dnd-check-setup",
        name: "Prepare Skill Check & Difficulty Class",
        description: "Configures the BG3-style skill check title, Difficulty Class, dice type, Advantage/Disadvantage, modifier, or Guidance buff on the user table.",
        tags: ["dnd", "check", "dc", "advantage", "disadvantage", "dm-tools"],
        examples: [
          "Set a DC 18 Persuasion check with Advantage.",
          "Enable Guidance (+1d4) and set Arcana DC 15."
        ]
      },
      {
        id: "dnd-table-roll",
        name: "Trigger Attested 3D Tabletop Roll",
        description: "Dispatches a roll request to the active browser 3D physics stage (single die or multi-dice pool) and seals the outcome with SHA-256 roll attestation.",
        tags: ["dice", "roll", "physics", "attestation", "d20", "pool"],
        examples: ["Roll 1d20 for Perception", "Roll 2d6 + 1d4"]
      },
      {
        id: "dnd-scene-sync",
        name: "Sync Shared Campaign & Scene State",
        description: "Reads or updates the shared campaign scene (location, tone, active NPCs, current narrative beat) kept in lockstep between the player table and Equol.",
        tags: ["dnd", "storytelling", "scene", "npc", "shared-state"],
        examples: [
          "Update scene location to Moonrise Towers and add Ketheric to active NPCs.",
          "Append narrative beat after Critical Success."
        ]
      },
      {
        id: "dnd-srd-rules",
        name: "SRD 5e Deterministic Rules & 18-Skill Engine",
        description: "Provides deterministic 5e mechanics data (all 18 Skills->Ability mappings, DC tiers, Advantage/Disadvantage, Action Economy, Cover, Resting, Conditions) to ground Equol storytelling.",
        tags: ["dnd", "rules", "srd", "mechanics", "skills", "reference"],
        examples: ["Look up DC tiers and Cover bonuses", "Resolve Investigation ability mapping"]
      }
    ]
  };
}
__name(buildArcaneDiceAgentCard, "buildArcaneDiceAgentCard");

// src/table/rtcAuth.ts
function bytesToBase64(bytes) {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}
__name(bytesToBase64, "bytesToBase64");
function toBase64Url(input) {
  const bytes = typeof input === "string" ? new TextEncoder().encode(input) : input;
  return bytesToBase64(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
__name(toBase64Url, "toBase64Url");
async function generateCoturnIceServer(params) {
  const ttl = Math.max(60, Math.min(86400, params.ttlSeconds ?? 3600));
  const expiry = Math.floor(Date.now() / 1e3) + ttl;
  const cleanPeer = String(params.peerId || "arcane").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 32) || "arcane";
  const username = `${expiry}:${cleanPeer}`;
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(params.authSecret),
    { name: "HMAC", hash: "SHA-1" },
    false,
    ["sign"]
  );
  const sigBuf = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(username));
  const credential = bytesToBase64(new Uint8Array(sigBuf));
  return {
    urls: params.urls,
    username,
    credential
  };
}
__name(generateCoturnIceServer, "generateCoturnIceServer");
async function mintLiveKitAccessToken(params) {
  const now = Math.floor(Date.now() / 1e3);
  const ttl = Math.max(120, Math.min(21600, params.ttlSeconds ?? 7200));
  const header = { alg: "HS256", typ: "JWT" };
  const payload = {
    iss: params.apiKey,
    sub: params.identity,
    name: params.participantName,
    nbf: now - 10,
    exp: now + ttl,
    video: {
      room: params.roomName,
      roomJoin: true,
      canPublish: true,
      canSubscribe: true,
      canPublishData: true
    }
  };
  const signingInput = `${toBase64Url(JSON.stringify(header))}.${toBase64Url(JSON.stringify(payload))}`;
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(params.apiSecret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sigBuf = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(signingInput));
  const signature = toBase64Url(new Uint8Array(sigBuf));
  return `${signingInput}.${signature}`;
}
__name(mintLiveKitAccessToken, "mintLiveKitAccessToken");
function parseCsvUrls(raw) {
  if (!raw) return [];
  return raw.split(",").map((u) => u.trim()).filter((u) => /^(stun|stuns|turn|turns):/i.test(u)).slice(0, 8);
}
__name(parseCsvUrls, "parseCsvUrls");

// src/table/validation.ts
var MAX_IMAGE_ASSET_BYTES = 6 * 1024 * 1024;
var ALLOWED_IMAGE_MIMES = /* @__PURE__ */ new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif"
]);
function sanitizeRoomId(raw) {
  const cleaned = String(raw || "arcane-hall").trim().replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 48);
  return cleaned || "arcane-hall";
}
__name(sanitizeRoomId, "sanitizeRoomId");
function sanitizeVoiceChannel(raw) {
  if (raw === "whisper-sanctum" || raw === "tavern-lounge") return raw;
  return "main-hall";
}
__name(sanitizeVoiceChannel, "sanitizeVoiceChannel");
var PARTY_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
function normalizePartyCode(raw) {
  const cleaned = String(raw || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 12);
  if (cleaned.length < 4) return "";
  return cleaned;
}
__name(normalizePartyCode, "normalizePartyCode");
function formatPartyCode(raw) {
  const clean = normalizePartyCode(raw);
  if (!clean) return "";
  if (clean.length === 6) {
    return `${clean.slice(0, 3)}-${clean.slice(3)}`;
  }
  return clean;
}
__name(formatPartyCode, "formatPartyCode");
function generateUnambiguousPartyCode(length = 6) {
  const randomValues = new Uint32Array(length);
  crypto.getRandomValues(randomValues);
  let out = "";
  for (let i = 0; i < length; i++) {
    out += PARTY_CODE_ALPHABET[randomValues[i] % PARTY_CODE_ALPHABET.length];
  }
  return out;
}
__name(generateUnambiguousPartyCode, "generateUnambiguousPartyCode");
function sanitizePeerId(raw) {
  return String(raw || "").trim().replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 64);
}
__name(sanitizePeerId, "sanitizePeerId");
function sanitizePartyTitle(raw) {
  const cleaned = String(raw || "").trim().replace(/\s+/g, " ").slice(0, 64);
  return cleaned || "Arcane Table Party";
}
__name(sanitizePartyTitle, "sanitizePartyTitle");
function sanitizeDmToken(raw) {
  return String(raw || "").trim().replace(/[^a-zA-Z0-9._-]/g, "").slice(0, 128);
}
__name(sanitizeDmToken, "sanitizeDmToken");
function sha256HexSync(input) {
  const bytes = new TextEncoder().encode(input);
  const K = new Uint32Array([
    1116352408,
    1899447441,
    3049323471,
    3921009573,
    961987163,
    1508970993,
    2453635748,
    2870763221,
    3624381080,
    310598401,
    607225278,
    1426881987,
    1925078388,
    2162078206,
    2614888103,
    3248222580,
    3835390401,
    4022224774,
    264347078,
    604807628,
    770255983,
    1249150122,
    1555081692,
    1996064986,
    2554220882,
    2821834349,
    2952996808,
    3210313671,
    3336571891,
    3584528711,
    113926993,
    338241895,
    666307205,
    773529912,
    1294757372,
    1396182291,
    1695183700,
    1986661051,
    2177026350,
    2456956037,
    2730485921,
    2820302411,
    3259730800,
    3345764771,
    3516065817,
    3600352804,
    4094571909,
    275423344,
    430227734,
    506948616,
    659060556,
    883997877,
    958139571,
    1322822218,
    1537002063,
    1747873779,
    1955562222,
    2024104815,
    2227730452,
    2361852424,
    2428436474,
    2756734187,
    3204031479,
    3329325298
  ]);
  const H = new Uint32Array([
    1779033703,
    3144134277,
    1013904242,
    2773480762,
    1359893119,
    2600822924,
    528734635,
    1541459225
  ]);
  const bitLen = bytes.length * 8;
  const padLen = (bytes.length + 8 >> 6) * 64 + 64;
  const padded = new Uint8Array(padLen);
  padded.set(bytes);
  padded[bytes.length] = 128;
  const view = new DataView(padded.buffer);
  view.setUint32(padLen - 8, Math.floor(bitLen / 4294967296), false);
  view.setUint32(padLen - 4, bitLen >>> 0, false);
  const w = new Uint32Array(64);
  for (let offset = 0; offset < padLen; offset += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(offset + i * 4, false);
    for (let i = 16; i < 64; i++) {
      const s0 = (w[i - 15] >>> 7 | w[i - 15] << 25) ^ (w[i - 15] >>> 18 | w[i - 15] << 14) ^ w[i - 15] >>> 3;
      const s1 = (w[i - 2] >>> 17 | w[i - 2] << 15) ^ (w[i - 2] >>> 19 | w[i - 2] << 13) ^ w[i - 2] >>> 10;
      w[i] = w[i - 16] + s0 + w[i - 7] + s1 >>> 0;
    }
    let [a, b, c, d, e, f, g, h] = H;
    for (let i = 0; i < 64; i++) {
      const S1 = (e >>> 6 | e << 26) ^ (e >>> 11 | e << 21) ^ (e >>> 25 | e << 7);
      const ch = e & f ^ ~e & g;
      const temp1 = h + S1 + ch + K[i] + w[i] >>> 0;
      const S0 = (a >>> 2 | a << 30) ^ (a >>> 13 | a << 19) ^ (a >>> 22 | a << 10);
      const maj = a & b ^ a & c ^ b & c;
      const temp2 = S0 + maj >>> 0;
      h = g;
      g = f;
      f = e;
      e = d + temp1 >>> 0;
      d = c;
      c = b;
      b = a;
      a = temp1 + temp2 >>> 0;
    }
    H[0] = H[0] + a >>> 0;
    H[1] = H[1] + b >>> 0;
    H[2] = H[2] + c >>> 0;
    H[3] = H[3] + d >>> 0;
    H[4] = H[4] + e >>> 0;
    H[5] = H[5] + f >>> 0;
    H[6] = H[6] + g >>> 0;
    H[7] = H[7] + h >>> 0;
  }
  return Array.from(H, (x) => x.toString(16).padStart(8, "0")).join("");
}
__name(sha256HexSync, "sha256HexSync");
function sanitizeWebRtcSignal(raw) {
  if (!raw || typeof raw !== "object") return null;
  const sig = raw;
  if (sig.kind === "offer" || sig.kind === "answer") {
    const sdpObj = sig.sdp && typeof sig.sdp === "object" ? sig.sdp : null;
    if (!sdpObj || typeof sdpObj.sdp !== "string" || sdpObj.sdp.length > 24e3) return null;
    return {
      kind: sig.kind,
      sdp: {
        type: sig.kind,
        sdp: sdpObj.sdp
      }
    };
  }
  if (sig.kind === "ice") {
    const candObj = sig.candidate && typeof sig.candidate === "object" ? sig.candidate : null;
    if (!candObj || typeof candObj.candidate !== "string" || candObj.candidate.length > 1500) {
      return null;
    }
    return {
      kind: "ice",
      candidate: {
        candidate: candObj.candidate,
        sdpMid: typeof candObj.sdpMid === "string" ? candObj.sdpMid.slice(0, 32) : "0",
        sdpMLineIndex: typeof candObj.sdpMLineIndex === "number" && Number.isFinite(candObj.sdpMLineIndex) ? candObj.sdpMLineIndex : 0
      }
    };
  }
  return null;
}
__name(sanitizeWebRtcSignal, "sanitizeWebRtcSignal");
function sanitizeSafeMediaUrl(raw) {
  if (typeof raw !== "string") return "";
  const trimmed = raw.trim();
  if (!trimmed) return "";
  if (trimmed.length > 55e5) return "";
  if (trimmed.startsWith("/api/table/assets/") || trimmed.startsWith("/assets/") || trimmed.startsWith("./assets/") || trimmed.startsWith("assets/")) {
    return trimmed;
  }
  if (trimmed.startsWith("data:image/")) {
    const lower = trimmed.toLowerCase();
    if (lower.startsWith("data:image/svg+xml")) {
      if (lower.includes("<script") || lower.includes("onload=") || lower.includes("onerror=")) {
        return "";
      }
      return trimmed;
    }
    if (lower.startsWith("data:image/png;") || lower.startsWith("data:image/jpeg;") || lower.startsWith("data:image/jpg;") || lower.startsWith("data:image/webp;") || lower.startsWith("data:image/gif;")) {
      return trimmed;
    }
    return "";
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.toString();
    }
  } catch {
    return "";
  }
  return "";
}
__name(sanitizeSafeMediaUrl, "sanitizeSafeMediaUrl");
function clampNum(val, min, max, fallback) {
  const num = Number(val);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, num));
}
__name(clampNum, "clampNum");
function createDefaultRoomState(roomId) {
  return {
    roomId: sanitizeRoomId(roomId),
    version: 1,
    updatedAt: Date.now(),
    map: {
      id: "default-grid",
      name: "Obsidian Battlegrid",
      imageUrl: "",
      width: 2400,
      height: 1600,
      offsetX: 0,
      offsetY: 0,
      scale: 1,
      gridType: "square",
      gridSizePx: 70,
      feetPerSquare: 5,
      gridColor: "#d9b878",
      gridOpacity: 0.24,
      snapToGrid: true
    },
    tokens: [],
    pins: [],
    drawings: [],
    fogEnabled: false,
    fogShapes: [],
    recentRolls: []
  };
}
__name(createDefaultRoomState, "createDefaultRoomState");
function sanitizeMapPatch(patch) {
  if (!patch || typeof patch !== "object") return {};
  const p = patch;
  const out = {};
  if (typeof p.id === "string") out.id = p.id.slice(0, 64);
  if (typeof p.name === "string") out.name = p.name.slice(0, 80);
  if (p.imageUrl !== void 0) out.imageUrl = sanitizeSafeMediaUrl(p.imageUrl);
  if (p.width !== void 0) out.width = clampNum(p.width, 300, 12e3, 2400);
  if (p.height !== void 0) out.height = clampNum(p.height, 300, 12e3, 1600);
  if (p.offsetX !== void 0) out.offsetX = clampNum(p.offsetX, -1e4, 1e4, 0);
  if (p.offsetY !== void 0) out.offsetY = clampNum(p.offsetY, -1e4, 1e4, 0);
  if (p.scale !== void 0) out.scale = clampNum(p.scale, 0.1, 10, 1);
  if (p.gridType === "square" || p.gridType === "hex" || p.gridType === "none") {
    out.gridType = p.gridType;
  }
  if (p.gridSizePx !== void 0) out.gridSizePx = clampNum(p.gridSizePx, 16, 260, 70);
  if (p.feetPerSquare !== void 0) out.feetPerSquare = clampNum(p.feetPerSquare, 1, 100, 5);
  if (typeof p.gridColor === "string") out.gridColor = p.gridColor.slice(0, 32);
  if (p.gridOpacity !== void 0) out.gridOpacity = clampNum(p.gridOpacity, 0, 1, 0.24);
  if (typeof p.snapToGrid === "boolean") out.snapToGrid = p.snapToGrid;
  return out;
}
__name(sanitizeMapPatch, "sanitizeMapPatch");
function sanitizeToken(raw) {
  if (!raw || typeof raw !== "object") return null;
  const t = raw;
  const id = typeof t.id === "string" ? t.id.slice(0, 64) : "";
  if (!id) return null;
  const shape = t.shape === "square" || t.shape === "hex" ? t.shape : "circle";
  const cropRaw = t.crop && typeof t.crop === "object" ? t.crop : null;
  const crop = cropRaw && Number.isFinite(Number(cropRaw.width)) && Number.isFinite(Number(cropRaw.height)) && Number(cropRaw.width) > 0 && Number(cropRaw.height) > 0 ? {
    x: clampNum(cropRaw.x, 0, 1e4, 0),
    y: clampNum(cropRaw.y, 0, 1e4, 0),
    width: clampNum(cropRaw.width, 1, 1e4, 128),
    height: clampNum(cropRaw.height, 1, 1e4, 128)
  } : void 0;
  return {
    id,
    name: String(t.name || "Hero").slice(0, 48),
    x: clampNum(t.x, -5e4, 5e4, 0),
    y: clampNum(t.y, -5e4, 5e4, 0),
    sizeUnits: clampNum(t.sizeUnits, 0.25, 8, 1),
    rotation: clampNum(t.rotation, -360, 360, 0),
    shape,
    imageUrl: sanitizeSafeMediaUrl(t.imageUrl),
    crop,
    borderColor: String(t.borderColor || "#e5c17b").slice(0, 32),
    hpCurrent: clampNum(t.hpCurrent, 0, 99999, 10),
    hpMax: clampNum(t.hpMax, 1, 99999, 10),
    ac: clampNum(t.ac, 1, 99, 10),
    elevationFt: clampNum(t.elevationFt, -1e3, 5e3, 0),
    auraRadiusFt: clampNum(t.auraRadiusFt, 0, 300, 0),
    auraColor: String(t.auraColor || "rgba(223, 192, 136, 0.16)").slice(0, 48),
    conditions: Array.isArray(t.conditions) ? t.conditions.filter((c) => typeof c === "string").map((c) => c.slice(0, 32)).slice(0, 12) : [],
    locked: Boolean(t.locked),
    hiddenFromPlayers: Boolean(t.hiddenFromPlayers),
    ownerPeerId: typeof t.ownerPeerId === "string" ? t.ownerPeerId.slice(0, 64) : void 0
  };
}
__name(sanitizeToken, "sanitizeToken");
function sanitizePin(raw) {
  if (!raw || typeof raw !== "object") return null;
  const p = raw;
  const id = typeof p.id === "string" ? p.id.slice(0, 64) : "";
  if (!id) return null;
  const validCats = /* @__PURE__ */ new Set(["lore", "quest", "danger", "loot", "npc", "secret"]);
  const category = typeof p.category === "string" && validCats.has(p.category) ? p.category : "lore";
  return {
    id,
    x: clampNum(p.x, -5e4, 5e4, 0),
    y: clampNum(p.y, -5e4, 5e4, 0),
    title: String(p.title || "Map Pin").slice(0, 80),
    notes: String(p.notes || "").slice(0, 2e3),
    category,
    color: String(p.color || "#dfc088").slice(0, 32),
    gmOnly: Boolean(p.gmOnly),
    createdBy: String(p.createdBy || "Table").slice(0, 40),
    updatedAt: Number.isFinite(Number(p.updatedAt)) ? Number(p.updatedAt) : Date.now()
  };
}
__name(sanitizePin, "sanitizePin");
function sanitizeDrawing(raw) {
  if (!raw || typeof raw !== "object") return null;
  const d = raw;
  const id = typeof d.id === "string" ? d.id.slice(0, 64) : "";
  if (!id) return null;
  const validKinds = /* @__PURE__ */ new Set(["brush", "line", "rect", "circle", "cone"]);
  const kind = typeof d.kind === "string" && validKinds.has(d.kind) ? d.kind : "brush";
  const points = Array.isArray(d.points) ? d.points.filter((n) => Number.isFinite(Number(n))).map((n) => clampNum(n, -5e4, 5e4, 0)).slice(0, 2e3) : [];
  return {
    id,
    kind,
    color: String(d.color || "#e5c17b").slice(0, 32),
    strokeWidth: clampNum(d.strokeWidth, 1, 48, 4),
    opacity: clampNum(d.opacity, 0.05, 1, 0.9),
    points,
    x: d.x !== void 0 ? clampNum(d.x, -5e4, 5e4, 0) : void 0,
    y: d.y !== void 0 ? clampNum(d.y, -5e4, 5e4, 0) : void 0,
    width: d.width !== void 0 ? clampNum(d.width, 0, 5e4, 0) : void 0,
    height: d.height !== void 0 ? clampNum(d.height, 0, 5e4, 0) : void 0,
    radius: d.radius !== void 0 ? clampNum(d.radius, 0, 25e3, 0) : void 0,
    angleDeg: d.angleDeg !== void 0 ? clampNum(d.angleDeg, -360, 360, 0) : void 0,
    authorId: String(d.authorId || "").slice(0, 64)
  };
}
__name(sanitizeDrawing, "sanitizeDrawing");
function sanitizeFogShape(raw) {
  if (!raw || typeof raw !== "object") return null;
  const s = raw;
  const id = typeof s.id === "string" ? s.id.slice(0, 64) : "";
  if (!id) return null;
  const mode = s.mode === "cover" ? "cover" : "reveal";
  const kind = s.kind === "rect" || s.kind === "circle" ? s.kind : "brush";
  return {
    id,
    mode,
    kind,
    points: Array.isArray(s.points) ? s.points.filter((n) => Number.isFinite(Number(n))).map((n) => clampNum(n, -5e4, 5e4, 0)).slice(0, 2e3) : void 0,
    x: s.x !== void 0 ? clampNum(s.x, -5e4, 5e4, 0) : void 0,
    y: s.y !== void 0 ? clampNum(s.y, -5e4, 5e4, 0) : void 0,
    width: s.width !== void 0 ? clampNum(s.width, 0, 5e4, 0) : void 0,
    height: s.height !== void 0 ? clampNum(s.height, 0, 5e4, 0) : void 0,
    radius: s.radius !== void 0 ? clampNum(s.radius, 0, 25e3, 0) : void 0,
    strokeWidth: s.strokeWidth !== void 0 ? clampNum(s.strokeWidth, 10, 600, 90) : void 0
  };
}
__name(sanitizeFogShape, "sanitizeFogShape");
function sanitizeSharedRoll(raw) {
  if (!raw || typeof raw !== "object") return null;
  const r = raw;
  const id = typeof r.id === "string" ? r.id.slice(0, 64) : "";
  if (!id) return null;
  return {
    id,
    senderName: String(r.senderName || "Adventurer").slice(0, 40),
    senderColor: String(r.senderColor || "#dfc088").slice(0, 32),
    checkLabel: String(r.checkLabel || "Roll").slice(0, 48),
    notation: String(r.notation || "1d20").slice(0, 64),
    total: clampNum(r.total, -1e3, 1e5, 0),
    rolls: Array.isArray(r.rolls) ? r.rolls.map((v) => clampNum(v, 0, 1e4, 1)).slice(0, 32) : [],
    dcTarget: r.dcTarget === null || r.dcTarget === void 0 ? null : clampNum(r.dcTarget, 1, 100, 10),
    dcPassed: typeof r.dcPassed === "boolean" ? r.dcPassed : void 0,
    isCriticalSuccess: Boolean(r.isCriticalSuccess),
    isCriticalFailure: Boolean(r.isCriticalFailure),
    timestamp: Number.isFinite(Number(r.timestamp)) ? Number(r.timestamp) : Date.now()
  };
}
__name(sanitizeSharedRoll, "sanitizeSharedRoll");

// cloudflare/worker.ts
var MAX_TOKENS_PER_ROOM = 250;
var MAX_PINS_PER_ROOM = 250;
var MAX_DRAWINGS_PER_ROOM = 400;
var MAX_FOG_SHAPES_PER_ROOM = 500;
var MAX_RECOVERY_EVENTS = 120;
var ASSET_MIGRATIONS = [
  {
    idMonotonicInc: 1,
    description: "Create table_assets content-addressed SQLite store",
    sql: `
      CREATE TABLE IF NOT EXISTS table_assets (
        id TEXT PRIMARY KEY,
        mime TEXT NOT NULL,
        bytes BLOB NOT NULL,
        created_at INTEGER NOT NULL
      );
    `
  }
];
var ROOM_MIGRATIONS = [
  {
    idMonotonicInc: 1,
    description: "Create room_kv persistent tabletop state store",
    sql: `
      CREATE TABLE IF NOT EXISTS room_kv (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
    `
  }
];
var PARTY_DIR_MIGRATIONS = [
  {
    idMonotonicInc: 1,
    description: "Create DM party invite registry and roster tables",
    sql: `
      CREATE TABLE IF NOT EXISTS parties (
        code TEXT PRIMARY KEY,
        room_id TEXT NOT NULL UNIQUE,
        title TEXT NOT NULL,
        host_peer_id TEXT NOT NULL,
        host_name TEXT NOT NULL,
        dm_token_hash TEXT NOT NULL,
        locked INTEGER NOT NULL DEFAULT 0,
        max_players INTEGER NOT NULL DEFAULT 12,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS party_members (
        code TEXT NOT NULL,
        peer_id TEXT NOT NULL,
        name TEXT NOT NULL,
        role TEXT NOT NULL,
        kicked INTEGER NOT NULL DEFAULT 0,
        joined_at INTEGER NOT NULL,
        PRIMARY KEY (code, peer_id)
      );
    `
  }
];
function jsonResponse(body, status = 200, extraHeaders) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, A2A-Version, X-A2A-Extensions",
      ...extraHeaders
    }
  });
}
__name(jsonResponse, "jsonResponse");
async function sha256Hex(buffer) {
  const hash = await crypto.subtle.digest("SHA-256", buffer);
  const bytes = new Uint8Array(hash);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}
__name(sha256Hex, "sha256Hex");
var ArcaneRoom = class extends Actor {
  static {
    __name(this, "ArcaneRoom");
  }
  async onRequest() {
    return jsonResponse({
      ok: true,
      legacy: true,
      actor: "ArcaneRoom",
      message: "Legacy ArcaneRoom DO preserved; active sessions route to ArcaneTableRoomDO."
    });
  }
};
var ArcaneAssetDO = class extends Actor {
  static {
    __name(this, "ArcaneAssetDO");
  }
  constructor(ctx, env2) {
    super(ctx, env2);
    this.storage.migrations = ASSET_MIGRATIONS;
    ctx.blockConcurrencyWhile(async () => {
      await this.storage.runMigrations();
    });
  }
  async onInit() {
    await this.storage.runMigrations();
  }
  async onRequest(request) {
    await this.storage.runMigrations();
    const url = new URL(request.url);
    const id = url.pathname.replace(/^\/+/, "");
    if (request.method === "POST" && id === "upload") {
      const contentType = (request.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
      if (!ALLOWED_IMAGE_MIMES.has(contentType)) {
        return jsonResponse({ error: "Unsupported image MIME type" }, 415);
      }
      const buf = await request.arrayBuffer();
      if (buf.byteLength === 0 || buf.byteLength > MAX_IMAGE_ASSET_BYTES) {
        return jsonResponse({ error: "Asset exceeds 6 MB size cap" }, 413);
      }
      const assetId = await sha256Hex(buf);
      this.ctx.storage.sql.exec(
        `INSERT OR IGNORE INTO table_assets (id, mime, bytes, created_at) VALUES (?, ?, ?, ?)`,
        assetId,
        contentType,
        new Uint8Array(buf),
        Date.now()
      );
      return jsonResponse({
        assetId,
        url: `/api/table/assets/${assetId}`,
        bytes: buf.byteLength,
        mime: contentType,
        storage: "actors-sqlite"
      });
    }
    if (request.method === "GET" && /^[a-f0-9]{16,64}$/.test(id)) {
      const cursor = this.ctx.storage.sql.exec(
        `SELECT mime, bytes FROM table_assets WHERE id = ? LIMIT 1`,
        id
      );
      const row = cursor.toArray()[0];
      if (!row) {
        return new Response("Asset not found", { status: 404 });
      }
      return new Response(row.bytes, {
        status: 200,
        headers: {
          "Content-Type": row.mime,
          "Cache-Control": "public, max-age=31536000, immutable",
          "X-Content-Type-Options": "nosniff"
        }
      });
    }
    return new Response("Method Not Allowed", { status: 405 });
  }
};
var ArcanePartyDirectoryDO = class extends Actor {
  static {
    __name(this, "ArcanePartyDirectoryDO");
  }
  constructor(ctx, env2) {
    super(ctx, env2);
    this.storage.migrations = PARTY_DIR_MIGRATIONS;
    ctx.blockConcurrencyWhile(async () => {
      await this.storage.runMigrations();
    });
  }
  async onInit() {
    await this.storage.runMigrations();
  }
  getPartyByCode(code) {
    const rows = this.sql`SELECT * FROM parties WHERE code = ${code} LIMIT 1`;
    return rows[0];
  }
  getPartyByRoomId(roomId) {
    const rows = this.sql`SELECT * FROM parties WHERE room_id = ${roomId} LIMIT 1`;
    return rows[0];
  }
  buildSummary(row) {
    const allMembers = this.sql`
      SELECT code, peer_id, name, role, kicked, joined_at
      FROM party_members
      WHERE code = ${row.code}
      ORDER BY joined_at ASC
    `;
    const active = [];
    const kickedPeers = [];
    const memberPeerIds = [];
    for (const m of allMembers) {
      if (Number(m.kicked) === 1) {
        kickedPeers.push(m.peer_id);
      } else {
        memberPeerIds.push(m.peer_id);
        active.push({
          peerId: m.peer_id,
          name: m.name,
          role: m.role === "gm" ? "gm" : "player",
          joinedAt: Number(m.joined_at)
        });
      }
    }
    const party = {
      code: row.code,
      formattedCode: formatPartyCode(row.code),
      roomId: row.room_id,
      title: row.title,
      hostPeerId: row.host_peer_id,
      hostName: row.host_name,
      locked: Number(row.locked) === 1,
      maxPlayers: Number(row.max_players),
      memberCount: active.length,
      members: active,
      createdAt: Number(row.created_at),
      updatedAt: Number(row.updated_at)
    };
    return { party, kickedPeers, memberPeerIds };
  }
  async syncRoomActor(row, kickedPeerId) {
    try {
      const { party, kickedPeers, memberPeerIds } = this.buildSummary(row);
      const payload = {
        code: row.code,
        dmTokenHash: row.dm_token_hash,
        kickedPeers,
        memberPeerIds,
        party,
        kickedPeerId
      };
      const stub = this.env.ARCANE_TABLE_ROOM.get(this.env.ARCANE_TABLE_ROOM.idFromName(row.room_id));
      await stub.setName(row.room_id);
      await stub.fetch(
        new Request(`https://table-room.internal/party-sync?room=${encodeURIComponent(row.room_id)}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload)
        })
      );
    } catch {
    }
  }
  async onRequest(request) {
    await this.storage.runMigrations();
    const url = new URL(request.url);
    const route = url.pathname.replace(/^\/+/, "");
    if (request.method === "POST" && route === "create") {
      const body = await request.json().catch(() => ({}));
      const hostPeerId = sanitizePeerId(body.hostPeerId);
      if (!hostPeerId) {
        return jsonResponse({ error: "Missing valid hostPeerId" }, 400);
      }
      const hostName = String(body.hostName || "Dungeon Master").trim().slice(0, 40) || "Dungeon Master";
      const title = sanitizePartyTitle(body.title);
      const maxPlayers = clampNum(body.maxPlayers, 2, 40, 12);
      const requestedRoomId = body.roomId ? sanitizeRoomId(body.roomId) : "";
      const randomBytes = new Uint8Array(24);
      crypto.getRandomValues(randomBytes);
      const dmToken = `dm_${Array.from(randomBytes, (b) => b.toString(16).padStart(2, "0")).join("")}`;
      const dmTokenHash = sha256HexSync(dmToken);
      const now = Date.now();
      let code = "";
      for (let i = 0; i < 12; i++) {
        const candidate = generateUnambiguousPartyCode(6);
        if (!this.getPartyByCode(candidate)) {
          code = candidate;
          break;
        }
      }
      if (!code) {
        return jsonResponse({ error: "Could not allocate unique DM party code" }, 500);
      }
      let roomId = requestedRoomId || `party-${code.toLowerCase()}`;
      if (this.getPartyByRoomId(roomId)) {
        roomId = `party-${code.toLowerCase()}`;
      }
      this.sql`
        INSERT INTO parties (code, room_id, title, host_peer_id, host_name, dm_token_hash, locked, max_players, created_at, updated_at)
        VALUES (${code}, ${roomId}, ${title}, ${hostPeerId}, ${hostName}, ${dmTokenHash}, 0, ${maxPlayers}, ${now}, ${now})
      `;
      this.sql`
        INSERT OR REPLACE INTO party_members (code, peer_id, name, role, kicked, joined_at)
        VALUES (${code}, ${hostPeerId}, ${hostName}, ${"gm"}, 0, ${now})
      `;
      const row = this.getPartyByCode(code);
      const { party } = this.buildSummary(row);
      await this.syncRoomActor(row);
      return jsonResponse({
        ok: true,
        code,
        formattedCode: party.formattedCode,
        roomId,
        dmToken,
        role: "gm",
        party
      });
    }
    if (request.method === "GET" && route.startsWith("by-room/")) {
      const roomId = sanitizeRoomId(route.slice("by-room/".length));
      const row = this.getPartyByRoomId(roomId);
      if (!row) return jsonResponse({ ok: true, party: null }, 200);
      return jsonResponse({ ok: true, party: this.buildSummary(row).party });
    }
    if (request.method === "GET" && route.startsWith("resolve/")) {
      const code = normalizePartyCode(route.slice("resolve/".length));
      if (!code) return jsonResponse({ ok: false, error: "Invalid DM party code format" }, 400);
      const row = this.getPartyByCode(code);
      if (!row) return jsonResponse({ ok: false, error: "No active party found for this DM code" }, 404);
      return jsonResponse({ ok: true, party: this.buildSummary(row).party });
    }
    if (request.method === "POST" && route === "join") {
      const body = await request.json().catch(() => ({}));
      const code = normalizePartyCode(body.code);
      const peerId = sanitizePeerId(body.peerId);
      const name = String(body.name || "Adventurer").trim().slice(0, 40) || "Adventurer";
      const dmToken = sanitizeDmToken(body.dmToken);
      if (!code) return jsonResponse({ ok: false, error: "Enter a valid 6-character DM party code." }, 400);
      if (!peerId) return jsonResponse({ ok: false, error: "Missing valid player peerId." }, 400);
      const row = this.getPartyByCode(code);
      if (!row) return jsonResponse({ ok: false, error: "Party code not found or has expired." }, 404);
      const isDm = Boolean(dmToken && sha256HexSync(dmToken) === row.dm_token_hash);
      const memberRows = this.sql`
        SELECT * FROM party_members WHERE code = ${code} AND peer_id = ${peerId} LIMIT 1
      `;
      const existing = memberRows[0];
      if (!isDm && existing && Number(existing.kicked) === 1) {
        return jsonResponse({ ok: false, code: "KICKED", error: "You were removed from this party by the DM." }, 403);
      }
      if (!isDm && Number(row.locked) === 1 && !existing) {
        return jsonResponse({ ok: false, code: "LOCKED", error: "This party is currently locked by the DM." }, 423);
      }
      const activeCountRows = this.sql`
        SELECT COUNT(*) as cnt FROM party_members WHERE code = ${code} AND kicked = 0
      `;
      const activeCount = Number(activeCountRows[0]?.cnt || 0);
      if (!isDm && !existing && activeCount >= Number(row.max_players)) {
        return jsonResponse({ ok: false, code: "FULL", error: `Party capacity reached (${row.max_players} adventurers max).` }, 409);
      }
      const assignedRole = isDm ? "gm" : "player";
      const joinedAt = existing ? Number(existing.joined_at) : Date.now();
      this.sql`
        INSERT OR REPLACE INTO party_members (code, peer_id, name, role, kicked, joined_at)
        VALUES (${code}, ${peerId}, ${name}, ${assignedRole}, 0, ${joinedAt})
      `;
      await this.syncRoomActor(row);
      const { party } = this.buildSummary(row);
      return jsonResponse({
        ok: true,
        code: row.code,
        formattedCode: party.formattedCode,
        roomId: row.room_id,
        role: assignedRole,
        party
      });
    }
    if (request.method === "POST" && route === "lock") {
      const body = await request.json().catch(() => ({}));
      const code = normalizePartyCode(body.code);
      const dmToken = sanitizeDmToken(body.dmToken);
      const locked = Boolean(body.locked);
      if (!code || !dmToken) return jsonResponse({ ok: false, error: "Missing party code or DM token" }, 400);
      const row = this.getPartyByCode(code);
      if (!row) return jsonResponse({ ok: false, error: "Party not found" }, 404);
      if (sha256HexSync(dmToken) !== row.dm_token_hash) {
        return jsonResponse({ ok: false, error: "Only the DM host can lock/unlock this party" }, 403);
      }
      this.sql`UPDATE parties SET locked = ${locked ? 1 : 0}, updated_at = ${Date.now()} WHERE code = ${code}`;
      const nextRow = this.getPartyByCode(code);
      await this.syncRoomActor(nextRow);
      return jsonResponse({ ok: true, party: this.buildSummary(nextRow).party });
    }
    if (request.method === "POST" && route === "rotate") {
      const body = await request.json().catch(() => ({}));
      const code = normalizePartyCode(body.code);
      const dmToken = sanitizeDmToken(body.dmToken);
      if (!code || !dmToken) return jsonResponse({ ok: false, error: "Missing party code or DM token" }, 400);
      const row = this.getPartyByCode(code);
      if (!row) return jsonResponse({ ok: false, error: "Party not found" }, 404);
      if (sha256HexSync(dmToken) !== row.dm_token_hash) {
        return jsonResponse({ ok: false, error: "Only the DM host can rotate the party code" }, 403);
      }
      let nextCode = "";
      for (let i = 0; i < 12; i++) {
        const candidate = generateUnambiguousPartyCode(6);
        if (candidate !== code && !this.getPartyByCode(candidate)) {
          nextCode = candidate;
          break;
        }
      }
      if (!nextCode) return jsonResponse({ ok: false, error: "Failed to generate replacement DM code" }, 500);
      this.sql`UPDATE parties SET code = ${nextCode}, updated_at = ${Date.now()} WHERE code = ${code}`;
      this.sql`UPDATE party_members SET code = ${nextCode} WHERE code = ${code}`;
      const nextRow = this.getPartyByCode(nextCode);
      await this.syncRoomActor(nextRow);
      return jsonResponse({ ok: true, previousCode: code, code: nextCode, party: this.buildSummary(nextRow).party });
    }
    if (request.method === "POST" && route === "kick") {
      const body = await request.json().catch(() => ({}));
      const code = normalizePartyCode(body.code);
      const dmToken = sanitizeDmToken(body.dmToken);
      const targetPeerId = sanitizePeerId(body.targetPeerId);
      if (!code || !dmToken || !targetPeerId) {
        return jsonResponse({ ok: false, error: "Missing party code, DM token, or targetPeerId" }, 400);
      }
      const row = this.getPartyByCode(code);
      if (!row) return jsonResponse({ ok: false, error: "Party not found" }, 404);
      if (sha256HexSync(dmToken) !== row.dm_token_hash) {
        return jsonResponse({ ok: false, error: "Only the DM host can remove players" }, 403);
      }
      if (targetPeerId === row.host_peer_id) {
        return jsonResponse({ ok: false, error: "DM host cannot kick themselves" }, 400);
      }
      this.sql`
        INSERT OR REPLACE INTO party_members (code, peer_id, name, role, kicked, joined_at)
        VALUES (${code}, ${targetPeerId}, ${"Removed Player"}, ${"player"}, 1, ${Date.now()})
      `;
      await this.syncRoomActor(row, targetPeerId);
      return jsonResponse({ ok: true, party: this.buildSummary(row).party });
    }
    return jsonResponse({ error: "Not Found" }, 404);
  }
};
var ArcaneTableRoomDO = class extends Actor {
  static {
    __name(this, "ArcaneTableRoomDO");
  }
  cachedState = null;
  cachedPartyAuth = null;
  roomId = "arcane-hall";
  nextSeq = 0;
  recoveryLog = [];
  static configuration = /* @__PURE__ */ __name(() => ({
    sockets: {
      upgradePath: "/ws/table"
    }
  }), "configuration");
  constructor(ctx, env2) {
    super(ctx, env2);
    this.storage.migrations = ROOM_MIGRATIONS;
    ctx.blockConcurrencyWhile(async () => {
      await this.storage.runMigrations();
    });
  }
  async onInit() {
    await this.storage.runMigrations();
    if (this.name && this.name !== "default") {
      this.roomId = sanitizeRoomId(this.name);
    }
  }
  shouldUpgradeSocket(request) {
    const url = new URL(request.url);
    const roomFromQuery = url.searchParams.get("room");
    if (roomFromQuery) {
      this.roomId = sanitizeRoomId(roomFromQuery);
    }
    return request.headers.get("Upgrade")?.toLowerCase() === "websocket";
  }
  loadState(fallbackRoomId) {
    if (this.cachedState) return this.cachedState;
    const rows = this.sql`SELECT value FROM room_kv WHERE key = ${"state"} LIMIT 1`;
    if (rows.length > 0) {
      try {
        const parsed = JSON.parse(rows[0].value);
        if (parsed && typeof parsed === "object") {
          this.roomId = sanitizeRoomId(parsed.roomId || fallbackRoomId);
          this.cachedState = parsed;
          return parsed;
        }
      } catch {
      }
    }
    this.roomId = sanitizeRoomId(fallbackRoomId);
    const fresh = createDefaultRoomState(this.roomId);
    this.saveState(fresh);
    return fresh;
  }
  saveState(state) {
    this.cachedState = state;
    this.sql`INSERT OR REPLACE INTO room_kv (key, value) VALUES (${"state"}, ${JSON.stringify(state)})`;
  }
  getConnectedPeers() {
    const byId = /* @__PURE__ */ new Map();
    for (const sock of this.ctx.getWebSockets()) {
      const att = sock.deserializeAttachment();
      if (att && att.peerId) {
        const { connectionId: _cid, ...cleanParticipant } = att;
        byId.set(att.peerId, cleanParticipant);
      }
    }
    return Array.from(byId.values());
  }
  appendRecovery(payload, opts) {
    this.nextSeq += 1;
    const withSeq = { ...payload, seq: this.nextSeq };
    this.recoveryLog.push({
      seq: this.nextSeq,
      targetPeerId: opts?.targetPeerId,
      excludePeerId: opts?.excludePeerId,
      payload: withSeq
    });
    if (this.recoveryLog.length > MAX_RECOVERY_EVENTS) {
      this.recoveryLog.shift();
    }
    return withSeq;
  }
  broadcast(payload, excludePeerId, trackRecovery = true) {
    const outbound = trackRecovery ? this.appendRecovery(payload, { excludePeerId }) : payload;
    const serialized = JSON.stringify(outbound);
    for (const sock of this.ctx.getWebSockets()) {
      const att = sock.deserializeAttachment();
      if (excludePeerId && att?.peerId === excludePeerId) continue;
      try {
        sock.send(serialized);
      } catch {
      }
    }
  }
  /**
   * Cloudflare Actor Alarm callback: trims ephemeral recovery buffers when all peers leave.
   */
  async sweepStaleRoomState(_payload) {
    if (this.ctx.getWebSockets().length === 0) {
      this.recoveryLog = this.recoveryLog.slice(-24);
    }
  }
  async scheduleIdleSweep() {
    try {
      const existing = this.alarms.getSchedules({ type: "delayed" });
      if (existing.length === 0) {
        await this.alarms.schedule(300, "sweepStaleRoomState", { reason: "idle-sweep" });
      }
    } catch {
    }
  }
  loadPartyAuth() {
    if (this.cachedPartyAuth) return this.cachedPartyAuth;
    const rows = this.sql`SELECT value FROM room_kv WHERE key = ${"party_auth"} LIMIT 1`;
    if (rows.length > 0) {
      try {
        const parsed = JSON.parse(rows[0].value);
        if (parsed && typeof parsed === "object") {
          this.cachedPartyAuth = parsed;
          return parsed;
        }
      } catch {
      }
    }
    return null;
  }
  savePartyAuth(auth) {
    this.cachedPartyAuth = auth;
    this.sql`INSERT OR REPLACE INTO room_kv (key, value) VALUES (${"party_auth"}, ${JSON.stringify(auth)})`;
  }
  async onRequest(request) {
    const url = new URL(request.url);
    const roomFromQuery = sanitizeRoomId(url.searchParams.get("room") || this.name || this.roomId);
    if (url.pathname.endsWith("/party-sync") && request.method === "POST") {
      const payload = await request.json().catch(() => null);
      if (payload && payload.party) {
        const { kickedPeerId, ...authState } = payload;
        this.savePartyAuth(authState);
        this.broadcast({ type: "party:meta", party: authState.party }, void 0, false);
        if (kickedPeerId) {
          for (const sock of this.ctx.getWebSockets()) {
            const att = sock.deserializeAttachment();
            if (att?.peerId === kickedPeerId) {
              try {
                sock.send(
                  JSON.stringify({
                    type: "party:kicked",
                    reason: "Removed from party by the Dungeon Master."
                  })
                );
                sock.close(4003, "Kicked by DM");
              } catch {
              }
              this.sockets.connections.delete(kickedPeerId);
              this.broadcast({ type: "peer:left", peerId: kickedPeerId }, kickedPeerId);
            }
          }
        }
      }
      return jsonResponse({ ok: true });
    }
    if (url.pathname.endsWith("/snapshot") && request.method === "GET") {
      const state = this.loadState(roomFromQuery);
      return jsonResponse({
        ok: true,
        actor: "ArcaneTableRoomDO",
        roomId: this.roomId,
        state,
        participants: this.getConnectedPeers()
      });
    }
    return jsonResponse({
      ok: true,
      actor: "ArcaneTableRoomDO",
      roomId: roomFromQuery,
      sockets: this.ctx.getWebSockets().length
    });
  }
  onWebSocketConnect(_ws, request) {
    const url = new URL(request.url);
    const roomFromQuery = url.searchParams.get("room");
    if (roomFromQuery) {
      this.roomId = sanitizeRoomId(roomFromQuery);
    }
  }
  onWebSocketMessage(ws, rawMessage) {
    let text = "";
    if (typeof rawMessage === "string") {
      text = rawMessage;
    } else {
      text = new TextDecoder().decode(rawMessage);
    }
    let msg;
    try {
      msg = JSON.parse(text);
    } catch {
      ws.send(JSON.stringify({ type: "error", message: "Invalid JSON payload" }));
      return;
    }
    if (!msg || typeof msg.type !== "string") return;
    if (msg.type === "ping") {
      ws.send(JSON.stringify({ type: "pong", ts: Date.now() }));
      return;
    }
    if (msg.type === "room:join") {
      const reqRoomId = sanitizeRoomId(msg.roomId || this.roomId);
      const peerId = sanitizePeerId(msg.peer?.peerId);
      if (!peerId) {
        ws.send(JSON.stringify({ type: "error", message: "Missing peerId on room:join" }));
        return;
      }
      const partyAuth = this.loadPartyAuth();
      const dmToken = sanitizeDmToken(msg.dmToken);
      const isAuthorizedDm = Boolean(
        partyAuth && dmToken && sha256HexSync(dmToken) === partyAuth.dmTokenHash
      );
      if (partyAuth) {
        if (!isAuthorizedDm && partyAuth.kickedPeers.includes(peerId)) {
          ws.send(
            JSON.stringify({
              type: "room:join_denied",
              code: "KICKED",
              message: "You were removed from this party by the DM."
            })
          );
          ws.close(4003, "Kicked by DM");
          return;
        }
        const alreadyMember = partyAuth.memberPeerIds.includes(peerId);
        if (!isAuthorizedDm && partyAuth.party.locked && !alreadyMember) {
          ws.send(
            JSON.stringify({
              type: "room:join_denied",
              code: "LOCKED",
              message: "This party is locked by the DM."
            })
          );
          ws.close(4003, "Party locked");
          return;
        }
      }
      const state2 = this.loadState(reqRoomId);
      const existingPeers = this.getConnectedPeers();
      if (existingPeers.length === 0 && state2.tokens.length === 0 && state2.pins.length === 0 && !state2.map.imageUrl && msg.initialState) {
        const sanitizedTokens = Array.isArray(msg.initialState.tokens) ? msg.initialState.tokens.map(sanitizeToken).filter((t) => Boolean(t)).slice(0, MAX_TOKENS_PER_ROOM) : [];
        const sanitizedPins = Array.isArray(msg.initialState.pins) ? msg.initialState.pins.map(sanitizePin).filter((p) => Boolean(p)).slice(0, MAX_PINS_PER_ROOM) : [];
        const mapPatch = sanitizeMapPatch(msg.initialState.map);
        const hydrated = {
          ...state2,
          map: { ...state2.map, ...mapPatch },
          tokens: sanitizedTokens,
          pins: sanitizedPins,
          fogEnabled: Boolean(msg.initialState.fogEnabled),
          updatedAt: Date.now()
        };
        this.saveState(hydrated);
      }
      const enforcedRole = partyAuth ? isAuthorizedDm ? "gm" : "player" : msg.peer?.role === "gm" ? "gm" : "player";
      const profile = {
        peerId,
        name: String(msg.peer?.name || "Adventurer").slice(0, 40),
        color: String(msg.peer?.color || "#dfc088").slice(0, 24),
        role: enforcedRole,
        voiceJoined: Boolean(msg.peer?.voiceJoined),
        micMuted: Boolean(msg.peer?.micMuted),
        isSpeaking: Boolean(msg.peer?.isSpeaking),
        voiceChannel: sanitizeVoiceChannel(msg.peer?.voiceChannel),
        cursor: null
      };
      for (const existingSock of this.ctx.getWebSockets()) {
        if (existingSock === ws) continue;
        const oldAtt = existingSock.deserializeAttachment();
        if (oldAtt?.peerId === peerId) {
          try {
            existingSock.close(4001, "Superseded by reconnect");
          } catch {
          }
        }
      }
      const attached = {
        ...profile,
        connectionId: crypto.randomUUID()
      };
      ws.serializeAttachment(attached);
      this.sockets.connections.set(peerId, ws);
      const latestState = this.loadState(reqRoomId);
      ws.send(
        JSON.stringify({
          type: "room:state",
          state: latestState,
          participants: this.getConnectedPeers(),
          yourPeerId: peerId,
          yourRole: enforcedRole,
          party: partyAuth?.party ?? null,
          latestSeq: this.nextSeq
        })
      );
      if (typeof msg.sinceSeq === "number" && Number.isFinite(msg.sinceSeq) && msg.sinceSeq >= 0) {
        for (const evt of this.recoveryLog) {
          if (evt.seq <= msg.sinceSeq) continue;
          if (evt.targetPeerId && evt.targetPeerId !== peerId) continue;
          if (evt.excludePeerId && evt.excludePeerId === peerId) continue;
          try {
            ws.send(JSON.stringify(evt.payload));
          } catch {
          }
        }
      }
      this.broadcast({ type: "peer:joined", peer: profile }, peerId);
      return;
    }
    const rawAtt = ws.deserializeAttachment();
    if (!rawAtt || !rawAtt.peerId) {
      ws.send(JSON.stringify({ type: "error", message: "Join room before mutating state" }));
      return;
    }
    const { connectionId: _cid, ...sender } = rawAtt;
    const state = this.loadState(this.roomId);
    switch (msg.type) {
      case "map:update": {
        const cleanPatch = sanitizeMapPatch(msg.patch);
        state.map = { ...state.map, ...cleanPatch };
        state.version += 1;
        state.updatedAt = Date.now();
        this.saveState(state);
        this.broadcast({ type: "map:updated", patch: cleanPatch, fromPeerId: sender.peerId }, sender.peerId);
        break;
      }
      case "token:upsert": {
        const cleanTok = sanitizeToken(msg.token);
        if (!cleanTok) return;
        const idx = state.tokens.findIndex((t) => t.id === cleanTok.id);
        if (idx >= 0) {
          state.tokens[idx] = cleanTok;
        } else if (state.tokens.length < MAX_TOKENS_PER_ROOM) {
          state.tokens.push(cleanTok);
        } else {
          return;
        }
        state.version += 1;
        state.updatedAt = Date.now();
        this.saveState(state);
        this.broadcast({ type: "token:upserted", token: cleanTok, fromPeerId: sender.peerId }, sender.peerId);
        break;
      }
      case "token:move": {
        if (!Number.isFinite(msg.x) || !Number.isFinite(msg.y)) return;
        const tok = state.tokens.find((t) => t.id === msg.tokenId);
        if (!tok) return;
        tok.x = Math.min(5e4, Math.max(-5e4, msg.x));
        tok.y = Math.min(5e4, Math.max(-5e4, msg.y));
        state.version += 1;
        state.updatedAt = Date.now();
        this.saveState(state);
        this.broadcast(
          { type: "token:moved", tokenId: tok.id, x: tok.x, y: tok.y, fromPeerId: sender.peerId },
          sender.peerId
        );
        break;
      }
      case "token:delete": {
        const prev = state.tokens.length;
        state.tokens = state.tokens.filter((t) => t.id !== msg.tokenId);
        if (state.tokens.length !== prev) {
          state.version += 1;
          state.updatedAt = Date.now();
          this.saveState(state);
          this.broadcast({ type: "token:deleted", tokenId: msg.tokenId, fromPeerId: sender.peerId }, sender.peerId);
        }
        break;
      }
      case "pin:upsert": {
        const cleanPin = sanitizePin(msg.pin);
        if (!cleanPin) return;
        const idx = state.pins.findIndex((p) => p.id === cleanPin.id);
        if (idx >= 0) {
          state.pins[idx] = cleanPin;
        } else if (state.pins.length < MAX_PINS_PER_ROOM) {
          state.pins.push(cleanPin);
        } else {
          return;
        }
        state.version += 1;
        state.updatedAt = Date.now();
        this.saveState(state);
        this.broadcast({ type: "pin:upserted", pin: cleanPin, fromPeerId: sender.peerId }, sender.peerId);
        break;
      }
      case "pin:delete": {
        const prev = state.pins.length;
        state.pins = state.pins.filter((p) => p.id !== msg.pinId);
        if (state.pins.length !== prev) {
          state.version += 1;
          state.updatedAt = Date.now();
          this.saveState(state);
          this.broadcast({ type: "pin:deleted", pinId: msg.pinId, fromPeerId: sender.peerId }, sender.peerId);
        }
        break;
      }
      case "drawing:add": {
        const cleanDrw = sanitizeDrawing(msg.drawing);
        if (!cleanDrw) return;
        if (!state.drawings.some((d) => d.id === cleanDrw.id)) {
          if (state.drawings.length >= MAX_DRAWINGS_PER_ROOM) {
            state.drawings.shift();
          }
          state.drawings.push(cleanDrw);
          state.version += 1;
          state.updatedAt = Date.now();
          this.saveState(state);
          this.broadcast({ type: "drawing:added", drawing: cleanDrw, fromPeerId: sender.peerId }, sender.peerId);
        }
        break;
      }
      case "drawing:undo": {
        if (state.drawings.length === 0) return;
        if (msg.authorId) {
          const revIdx = [...state.drawings].reverse().findIndex((d) => d.authorId === msg.authorId);
          if (revIdx !== -1) state.drawings.splice(state.drawings.length - 1 - revIdx, 1);
        } else {
          state.drawings.pop();
        }
        state.version += 1;
        state.updatedAt = Date.now();
        this.saveState(state);
        this.broadcast({ type: "drawing:replaced", drawings: state.drawings, fromPeerId: sender.peerId }, sender.peerId);
        break;
      }
      case "drawing:clear": {
        state.drawings = [];
        state.version += 1;
        state.updatedAt = Date.now();
        this.saveState(state);
        this.broadcast({ type: "drawing:replaced", drawings: [], fromPeerId: sender.peerId }, sender.peerId);
        break;
      }
      case "fog:toggle": {
        state.fogEnabled = Boolean(msg.enabled);
        state.version += 1;
        state.updatedAt = Date.now();
        this.saveState(state);
        this.broadcast(
          { type: "fog:updated", fogEnabled: state.fogEnabled, fogShapes: state.fogShapes, fromPeerId: sender.peerId },
          sender.peerId
        );
        break;
      }
      case "fog:add": {
        const cleanShape = sanitizeFogShape(msg.shape);
        if (!cleanShape) return;
        if (!state.fogShapes.some((s) => s.id === cleanShape.id)) {
          if (state.fogShapes.length >= MAX_FOG_SHAPES_PER_ROOM) {
            state.fogShapes.shift();
          }
          state.fogShapes.push(cleanShape);
          state.version += 1;
          state.updatedAt = Date.now();
          this.saveState(state);
          this.broadcast(
            { type: "fog:updated", fogEnabled: state.fogEnabled, fogShapes: state.fogShapes, fromPeerId: sender.peerId },
            sender.peerId
          );
        }
        break;
      }
      case "fog:clear": {
        state.fogShapes = [];
        state.version += 1;
        state.updatedAt = Date.now();
        this.saveState(state);
        this.broadcast(
          { type: "fog:updated", fogEnabled: state.fogEnabled, fogShapes: [], fromPeerId: sender.peerId },
          sender.peerId
        );
        break;
      }
      case "ping:emit": {
        if (!msg.ping) return;
        this.broadcast({ type: "ping:emitted", ping: msg.ping, fromPeerId: sender.peerId }, sender.peerId, false);
        break;
      }
      case "cursor:move": {
        if (!Number.isFinite(msg.x) || !Number.isFinite(msg.y)) return;
        this.broadcast(
          { type: "cursor:moved", peerId: sender.peerId, x: msg.x, y: msg.y },
          sender.peerId,
          false
        );
        break;
      }
      case "dice:roll": {
        const cleanRoll = sanitizeSharedRoll(msg.roll);
        if (!cleanRoll) return;
        if (!state.recentRolls.some((r) => r.id === cleanRoll.id)) {
          state.recentRolls = [cleanRoll, ...state.recentRolls].slice(0, 25);
          state.version += 1;
          state.updatedAt = Date.now();
          this.saveState(state);
          this.broadcast({ type: "dice:rolled", roll: cleanRoll, fromPeerId: sender.peerId }, sender.peerId);
        }
        break;
      }
      case "voice:state": {
        const nextJoined = Boolean(msg.voiceJoined);
        const nextMuted = Boolean(msg.micMuted);
        const nextChannel = msg.voiceChannel !== void 0 ? sanitizeVoiceChannel(msg.voiceChannel) : sender.voiceChannel || "main-hall";
        const structuralChange = sender.voiceJoined !== nextJoined || sender.micMuted !== nextMuted || sender.voiceChannel !== nextChannel;
        const updated = {
          ...sender,
          connectionId: sender.peerId,
          voiceJoined: nextJoined,
          micMuted: nextMuted,
          isSpeaking: Boolean(msg.isSpeaking),
          voiceChannel: nextChannel
        };
        ws.serializeAttachment(updated);
        const { connectionId: _uCid, ...cleanUpdated } = updated;
        this.broadcast({ type: "peer:updated", peer: cleanUpdated }, sender.peerId, structuralChange);
        break;
      }
      case "voice:soundboard": {
        const channel = sanitizeVoiceChannel(msg.channel);
        const cueId = String(msg.cueId || "").slice(0, 32);
        const senderName = String(msg.senderName || "Adventurer").slice(0, 40);
        if (!cueId) return;
        this.broadcast(
          {
            type: "voice:soundboard",
            channel,
            cueId,
            senderName,
            fromPeerId: sender.peerId
          },
          sender.peerId,
          false
        );
        break;
      }
      case "webrtc:signal": {
        if (typeof msg.toPeerId !== "string" || !msg.toPeerId.trim()) return;
        const toPeerId = msg.toPeerId.slice(0, 64);
        const cleanSignal = sanitizeWebRtcSignal(msg.signal);
        if (!cleanSignal) return;
        const payload = this.appendRecovery(
          {
            type: "webrtc:signal",
            fromPeerId: sender.peerId,
            signal: cleanSignal
          },
          { targetPeerId: toPeerId }
        );
        const serialized = JSON.stringify(payload);
        for (const sock of this.ctx.getWebSockets()) {
          if (sock === ws) continue;
          const targetAtt = sock.deserializeAttachment();
          if (targetAtt?.peerId === toPeerId) {
            try {
              sock.send(serialized);
              break;
            } catch {
            }
          }
        }
        break;
      }
    }
  }
  onWebSocketDisconnect(ws) {
    const att = ws.deserializeAttachment();
    if (att?.peerId) {
      const stillActive = this.ctx.getWebSockets().some((other) => {
        if (other === ws) return false;
        const otherAtt = other.deserializeAttachment();
        return otherAtt?.peerId === att.peerId;
      });
      if (!stillActive) {
        this.sockets.connections.delete(att.peerId);
        this.broadcast({ type: "peer:left", peerId: att.peerId }, att.peerId);
      }
    }
    if (this.ctx.getWebSockets().length === 0) {
      void this.scheduleIdleSweep();
    }
  }
  async webSocketClose(ws, code) {
    try {
      const safeCode = code >= 1e3 && code <= 4999 && code !== 1005 && code !== 1006 ? code : 1e3;
      ws.close(safeCode, "Connection closed");
    } catch {
    }
    this.onWebSocketDisconnect(ws);
  }
  async webSocketError(ws) {
    this.onWebSocketDisconnect(ws);
  }
};
var worker_default = {
  async fetch(request, env2) {
    const url = new URL(request.url);
    if (request.method === "OPTIONS" && (url.pathname.startsWith("/api/") || url.pathname.startsWith("/.well-known/") || url.pathname === "/a2a")) {
      return new Response(null, {
        status: 204,
        headers: {
          "Access-Control-Allow-Origin": "*",
          "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
          "Access-Control-Allow-Headers": "Content-Type, A2A-Version, X-A2A-Extensions"
        }
      });
    }
    if (url.pathname === "/api/health") {
      const coturnUrls = parseCsvUrls(env2.COTURN_URLS);
      const coturnConfigured = Boolean(coturnUrls.length > 0 && env2.COTURN_AUTH_SECRET);
      const cfTurnConfigured = Boolean(env2.TURN_KEY_ID && env2.TURN_KEY_API_TOKEN);
      const livekitConfigured = Boolean(
        env2.LIVEKIT_URL && env2.LIVEKIT_API_KEY && env2.LIVEKIT_API_SECRET
      );
      return jsonResponse({
        ok: true,
        runtime: "cloudflare-workers",
        edge: Boolean(request.cf),
        features: {
          durableObjects: true,
          cloudflareActors: true,
          webSocketHibernation: true,
          socketIoEnabled: false,
          streamRecovery: true,
          turnConfigured: cfTurnConfigured || coturnConfigured,
          cfTurnConfigured,
          coturnConfigured,
          livekitConfigured,
          assetStore: env2.ARCANE_ASSETS ? "r2" : "actors-sqlite",
          geminiConfigured: Boolean(env2.GEMINI_API_KEY)
        }
      });
    }
    if (url.pathname === "/.well-known/agent-card.json" || url.pathname === "/.well-known/agent.json") {
      return jsonResponse(buildArcaneDiceAgentCard(url.origin), 200, {
        "Cache-Control": "public, max-age=300"
      });
    }
    if (url.pathname === "/a2a" && request.method === "POST") {
      const rpc = await request.json().catch(() => null);
      if (!rpc || rpc.jsonrpc !== "2.0" || typeof rpc.method !== "string") {
        return jsonResponse(
          { jsonrpc: "2.0", id: rpc?.id ?? null, error: { code: -32600, message: "Invalid JSON-RPC request" } },
          400
        );
      }
      if (rpc.method !== "message/send" && rpc.method !== "tasks/send" && rpc.method !== "SendMessage") {
        return jsonResponse(
          { jsonrpc: "2.0", id: rpc.id ?? null, error: { code: -32601, message: `Method not found: ${rpc.method}` } },
          404
        );
      }
      const message = rpc.params?.message || { parts: [{ kind: "text", text: "" }] };
      const text = (Array.isArray(message.parts) ? message.parts : []).map((p) => typeof p?.text === "string" ? p.text : "").filter(Boolean).join("\n").trim();
      const taskId = message.taskId || crypto.randomUUID();
      const contextId = message.contextId || crypto.randomUUID();
      const action = /\b(roll|پرتاب|تاس)\b/i.test(text) ? "roll-requested" : "context-ready";
      const responseText = action === "roll-requested" ? "A roll request is ready for the active Arcane Table room." : "Arcane Dice & Arcane Table Actors are online at Cloudflare Edge.";
      return jsonResponse({
        jsonrpc: "2.0",
        id: rpc.id ?? null,
        result: {
          id: taskId,
          contextId,
          status: { state: "completed", timestamp: (/* @__PURE__ */ new Date()).toISOString() },
          artifacts: [
            {
              artifactId: `artifact_${taskId}`,
              parts: [
                { kind: "text", text: responseText },
                { kind: "data", data: { action, query: text, provider: "arcane-dice-actors" } }
              ]
            }
          ]
        }
      });
    }
    if (url.pathname === "/api/rtc/ice-servers" && (request.method === "GET" || request.method === "POST")) {
      const iceServers = [];
      let cfTurnActive = false;
      let coturnActive = false;
      let peerId = url.searchParams.get("peerId") || "arcane";
      if (request.method === "POST") {
        try {
          const body = await request.clone().json();
          if (body?.peerId) peerId = String(body.peerId).slice(0, 48);
        } catch {
        }
      }
      if (env2.TURN_KEY_ID && env2.TURN_KEY_API_TOKEN) {
        try {
          const cfRes = await fetch(
            `https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(env2.TURN_KEY_ID)}/credentials/generate-ice-servers`,
            {
              method: "POST",
              headers: {
                Authorization: `Bearer ${env2.TURN_KEY_API_TOKEN}`,
                "Content-Type": "application/json"
              },
              body: JSON.stringify({ ttl: 3600 })
            }
          );
          if (cfRes.ok) {
            const payload = await cfRes.json();
            if (Array.isArray(payload.iceServers) && payload.iceServers.length > 0) {
              iceServers.push(...payload.iceServers);
              cfTurnActive = true;
            }
          }
        } catch {
        }
      }
      const coturnUrls = parseCsvUrls(env2.COTURN_URLS);
      if (coturnUrls.length > 0 && env2.COTURN_AUTH_SECRET) {
        try {
          const coturnEntry = await generateCoturnIceServer({
            urls: coturnUrls,
            authSecret: env2.COTURN_AUTH_SECRET,
            peerId,
            ttlSeconds: 3600
          });
          iceServers.push(coturnEntry);
          coturnActive = true;
        } catch {
        }
      }
      iceServers.push({
        urls: [
          "stun:stun.cloudflare.com:3478",
          "stun:stun.l.google.com:19302"
        ]
      });
      return jsonResponse({
        iceServers,
        turnConfigured: cfTurnActive || coturnActive,
        cfTurnConfigured: cfTurnActive,
        coturnConfigured: coturnActive,
        livekitConfigured: Boolean(
          env2.LIVEKIT_URL && env2.LIVEKIT_API_KEY && env2.LIVEKIT_API_SECRET
        ),
        provider: cfTurnActive ? coturnActive ? "cloudflare-realtime-turn+coturn" : "cloudflare-realtime-turn" : coturnActive ? "coturn-hmac-rest" : "public-stun",
        ttl: cfTurnActive || coturnActive ? 3600 : 300
      });
    }
    if (url.pathname === "/api/rtc/livekit-token" && request.method === "POST") {
      const lkUrl = env2.LIVEKIT_URL?.trim();
      const lkKey = env2.LIVEKIT_API_KEY?.trim();
      const lkSecret = env2.LIVEKIT_API_SECRET?.trim();
      if (!lkUrl || !lkKey || !lkSecret) {
        return jsonResponse({ ok: true, configured: false }, 200);
      }
      let body = {};
      try {
        body = await request.json();
      } catch {
        return jsonResponse({ configured: true, error: "Invalid JSON body" }, 400);
      }
      const roomId = sanitizeRoomId(body.roomId);
      const channel = sanitizeVoiceChannel(body.channel);
      const peerId = String(body.peerId || "").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 64);
      const name = String(body.name || "Adventurer").slice(0, 40);
      if (!peerId) {
        return jsonResponse({ configured: true, error: "Missing peerId" }, 400);
      }
      const roomName = `${roomId}__${channel}`;
      const token = await mintLiveKitAccessToken({
        apiKey: lkKey,
        apiSecret: lkSecret,
        roomName,
        identity: peerId,
        participantName: name,
        ttlSeconds: 7200
      });
      return jsonResponse({
        configured: true,
        url: lkUrl,
        token,
        roomName
      });
    }
    if (url.pathname === "/api/table/assets" && request.method === "POST") {
      if (env2.ARCANE_ASSETS) {
        const contentType = (request.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
        if (!ALLOWED_IMAGE_MIMES.has(contentType)) {
          return jsonResponse({ error: "Unsupported image MIME type" }, 415);
        }
        const buf = await request.arrayBuffer();
        if (buf.byteLength === 0 || buf.byteLength > MAX_IMAGE_ASSET_BYTES) {
          return jsonResponse({ error: "Asset exceeds 6 MB size cap" }, 413);
        }
        const assetId = await sha256Hex(buf);
        const existing = await env2.ARCANE_ASSETS.head(assetId);
        if (!existing) {
          await env2.ARCANE_ASSETS.put(assetId, buf, {
            httpMetadata: { contentType, cacheControl: "public, max-age=31536000, immutable" }
          });
        }
        return jsonResponse({
          assetId,
          url: `/api/table/assets/${assetId}`,
          bytes: buf.byteLength,
          mime: contentType,
          storage: "r2"
        });
      }
      const storeStub = env2.ARCANE_ASSET_STORE.get(env2.ARCANE_ASSET_STORE.idFromName("global-assets"));
      await storeStub.setName("global-assets");
      const res = await storeStub.fetch(
        new Request("https://asset-store.internal/upload", {
          method: "POST",
          headers: request.headers,
          body: request.body
        })
      );
      const out = new Response(res.body, res);
      out.headers.set("Access-Control-Allow-Origin", "*");
      return out;
    }
    if (url.pathname.startsWith("/api/table/assets/") && request.method === "GET") {
      const assetId = url.pathname.slice("/api/table/assets/".length);
      if (!/^[a-f0-9]{16,64}$/.test(assetId)) {
        return new Response("Invalid asset ID", { status: 400 });
      }
      if (env2.ARCANE_ASSETS) {
        const obj = await env2.ARCANE_ASSETS.get(assetId);
        if (!obj) return new Response("Not found", { status: 404 });
        return new Response(obj.body, {
          status: 200,
          headers: {
            "Content-Type": obj.httpMetadata?.contentType || "image/webp",
            "Cache-Control": "public, max-age=31536000, immutable",
            "Access-Control-Allow-Origin": "*",
            "X-Content-Type-Options": "nosniff"
          }
        });
      }
      const storeStub = env2.ARCANE_ASSET_STORE.get(env2.ARCANE_ASSET_STORE.idFromName("global-assets"));
      await storeStub.setName("global-assets");
      const res = await storeStub.fetch(new Request(`https://asset-store.internal/${assetId}`, { method: "GET" }));
      const out = new Response(res.body, res);
      out.headers.set("Access-Control-Allow-Origin", "*");
      return out;
    }
    if (url.pathname.startsWith("/api/party/")) {
      const dirStub = env2.ARCANE_PARTY_DIR.get(env2.ARCANE_PARTY_DIR.idFromName("global-party-directory"));
      await dirStub.setName("global-party-directory");
      const subPath = url.pathname.slice("/api/party/".length);
      let mappedPath = subPath;
      if (request.method === "GET" && !subPath.startsWith("by-room/") && !subPath.startsWith("resolve/")) {
        mappedPath = `resolve/${subPath}`;
      }
      const res = await dirStub.fetch(
        new Request(`https://party-dir.internal/${mappedPath}`, {
          method: request.method,
          headers: request.headers,
          body: request.method === "POST" ? request.body : void 0
        })
      );
      const out = new Response(res.body, res);
      out.headers.set("Access-Control-Allow-Origin", "*");
      return out;
    }
    if (url.pathname === "/ws/table" || url.pathname.startsWith("/ws/table/")) {
      const roomId = sanitizeRoomId(url.searchParams.get("room"));
      const roomStub = env2.ARCANE_TABLE_ROOM.get(env2.ARCANE_TABLE_ROOM.idFromName(roomId));
      await roomStub.setName(roomId);
      return roomStub.fetch(request);
    }
    if (url.pathname === "/api/a2a/table-events" && request.method === "GET") {
      return new Response('event: edge-ready\ndata: {"ok":true,"mode":"edge"}\n\n', {
        status: 200,
        headers: {
          "Content-Type": "text/event-stream; charset=utf-8",
          "Cache-Control": "no-cache, no-transform",
          "Access-Control-Allow-Origin": "*"
        }
      });
    }
    if (url.pathname === "/api/a2a/table-state") {
      return jsonResponse({ ok: true, edge: true });
    }
    if (env2.ASSETS) {
      return env2.ASSETS.fetch(request);
    }
    return new Response("Not Found", { status: 404 });
  }
};

// ../../root/.npm/_npx/32026684e21afda6/node_modules/wrangler/templates/middleware/middleware-ensure-req-body-drained.ts
var drainBody = /* @__PURE__ */ __name(async (request, env2, _ctx, middlewareCtx) => {
  try {
    return await middlewareCtx.next(request, env2);
  } finally {
    try {
      if (request.body !== null && !request.bodyUsed) {
        const reader = request.body.getReader();
        while (!(await reader.read()).done) {
        }
      }
    } catch (e) {
      console.error("Failed to drain the unused request body.", e);
    }
  }
}, "drainBody");
var middleware_ensure_req_body_drained_default = drainBody;

// ../../root/.npm/_npx/32026684e21afda6/node_modules/wrangler/templates/middleware/middleware-miniflare3-json-error.ts
function reduceError(e) {
  return {
    name: e?.name,
    message: e?.message ?? String(e),
    stack: e?.stack,
    cause: e?.cause === void 0 ? void 0 : reduceError(e.cause)
  };
}
__name(reduceError, "reduceError");
var jsonError = /* @__PURE__ */ __name(async (request, env2, _ctx, middlewareCtx) => {
  try {
    return await middlewareCtx.next(request, env2);
  } catch (e) {
    const error = reduceError(e);
    const body = JSON.stringify(error);
    const headers = {
      "Content-Type": "application/json",
      "MF-Experimental-Error-Stack": "true"
    };
    const encoded = encodeURIComponent(body);
    if (encoded.length <= 8192) {
      headers["MF-Experimental-Error-Stack-Payload"] = encoded;
    }
    return new Response(body, { status: 500, headers });
  }
}, "jsonError");
var middleware_miniflare3_json_error_default = jsonError;

// .wrangler/tmp/bundle-sIXLAj/middleware-insertion-facade.js
var __INTERNAL_WRANGLER_MIDDLEWARE__ = [
  middleware_ensure_req_body_drained_default,
  middleware_miniflare3_json_error_default
];
var middleware_insertion_facade_default = worker_default;

// ../../root/.npm/_npx/32026684e21afda6/node_modules/wrangler/templates/middleware/common.ts
var __facade_middleware__ = [];
function __facade_register__(...args) {
  __facade_middleware__.push(...args.flat());
}
__name(__facade_register__, "__facade_register__");
function __facade_invokeChain__(request, env2, ctx, dispatch, middlewareChain) {
  const [head, ...tail] = middlewareChain;
  const middlewareCtx = {
    dispatch,
    next(newRequest, newEnv) {
      return __facade_invokeChain__(newRequest, newEnv, ctx, dispatch, tail);
    }
  };
  return head(request, env2, ctx, middlewareCtx);
}
__name(__facade_invokeChain__, "__facade_invokeChain__");
function __facade_invoke__(request, env2, ctx, dispatch, finalMiddleware) {
  return __facade_invokeChain__(request, env2, ctx, dispatch, [
    ...__facade_middleware__,
    finalMiddleware
  ]);
}
__name(__facade_invoke__, "__facade_invoke__");

// .wrangler/tmp/bundle-sIXLAj/middleware-loader.entry.ts
var __Facade_ScheduledController__ = class ___Facade_ScheduledController__ {
  constructor(scheduledTime, cron, noRetry) {
    this.scheduledTime = scheduledTime;
    this.cron = cron;
    this.#noRetry = noRetry;
  }
  static {
    __name(this, "__Facade_ScheduledController__");
  }
  #noRetry;
  noRetry() {
    if (!(this instanceof ___Facade_ScheduledController__)) {
      throw new TypeError("Illegal invocation");
    }
    this.#noRetry();
  }
};
function wrapExportedHandler(worker) {
  if (__INTERNAL_WRANGLER_MIDDLEWARE__ === void 0 || __INTERNAL_WRANGLER_MIDDLEWARE__.length === 0) {
    return worker;
  }
  for (const middleware of __INTERNAL_WRANGLER_MIDDLEWARE__) {
    __facade_register__(middleware);
  }
  const fetchDispatcher = /* @__PURE__ */ __name(function(request, env2, ctx) {
    if (worker.fetch === void 0) {
      throw new Error("Handler does not export a fetch() function.");
    }
    return worker.fetch(request, env2, ctx);
  }, "fetchDispatcher");
  return {
    ...worker,
    fetch(request, env2, ctx) {
      const dispatcher = /* @__PURE__ */ __name(function(type, init) {
        if (type === "scheduled" && worker.scheduled !== void 0) {
          const controller = new __Facade_ScheduledController__(
            Date.now(),
            init.cron ?? "",
            () => {
            }
          );
          return worker.scheduled(controller, env2, ctx);
        }
      }, "dispatcher");
      return __facade_invoke__(request, env2, ctx, dispatcher, fetchDispatcher);
    }
  };
}
__name(wrapExportedHandler, "wrapExportedHandler");
function wrapWorkerEntrypoint(klass) {
  if (__INTERNAL_WRANGLER_MIDDLEWARE__ === void 0 || __INTERNAL_WRANGLER_MIDDLEWARE__.length === 0) {
    return klass;
  }
  for (const middleware of __INTERNAL_WRANGLER_MIDDLEWARE__) {
    __facade_register__(middleware);
  }
  return class extends klass {
    #fetchDispatcher = /* @__PURE__ */ __name((request, env2, ctx) => {
      this.env = env2;
      this.ctx = ctx;
      if (super.fetch === void 0) {
        throw new Error("Entrypoint class does not define a fetch() function.");
      }
      return super.fetch(request);
    }, "#fetchDispatcher");
    #dispatcher = /* @__PURE__ */ __name((type, init) => {
      if (type === "scheduled" && super.scheduled !== void 0) {
        const controller = new __Facade_ScheduledController__(
          Date.now(),
          init.cron ?? "",
          () => {
          }
        );
        return super.scheduled(controller);
      }
    }, "#dispatcher");
    fetch(request) {
      return __facade_invoke__(
        request,
        this.env,
        this.ctx,
        this.#dispatcher,
        this.#fetchDispatcher
      );
    }
  };
}
__name(wrapWorkerEntrypoint, "wrapWorkerEntrypoint");
var WRAPPED_ENTRY;
if (typeof middleware_insertion_facade_default === "object") {
  WRAPPED_ENTRY = wrapExportedHandler(middleware_insertion_facade_default);
} else if (typeof middleware_insertion_facade_default === "function") {
  WRAPPED_ENTRY = wrapWorkerEntrypoint(middleware_insertion_facade_default);
}
var middleware_loader_entry_default = WRAPPED_ENTRY;
export {
  ArcaneAssetDO,
  ArcanePartyDirectoryDO,
  ArcaneRoom,
  ArcaneTableRoomDO,
  __INTERNAL_WRANGLER_MIDDLEWARE__,
  middleware_loader_entry_default as default
};
//# sourceMappingURL=worker.js.map
