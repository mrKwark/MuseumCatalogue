import { BaseMuseumItem } from "./BaseMuseumItem";

/**
 * Exhibition
 * Represents a scheduled exhibition in the museum.
 */
export class Exhibition extends BaseMuseumItem {
  private _name: string;
  private _startDate: string; // ISO date string (YYYY-MM-DD)
  private _endDate: string;
  private _hall: string;
  private _curator: string;
  private _description: string;

  constructor(
    id: string,
    name: string,
    startDate: string,
    endDate: string,
    hall: string,
    curator: string,
    description: string,
  ) {
    super(id);
    this._name = name;
    this._startDate = startDate;
    this._endDate = endDate;
    this._hall = hall;
    this._curator = curator;
    this._description = description;
  }

  public get name() { return this._name; }
  public set name(v: string) { this._name = v; }

  public get startDate() { return this._startDate; }
  public set startDate(v: string) { this._startDate = v; }

  public get endDate() { return this._endDate; }
  public set endDate(v: string) { this._endDate = v; }

  public get hall() { return this._hall; }
  public set hall(v: string) { this._hall = v; }

  public get curator() { return this._curator; }
  public set curator(v: string) { this._curator = v; }

  public get description() { return this._description; }
  public set description(v: string) { this._description = v; }

  public getDisplayInfo(): string {
    return `Exhibition: ${this._name} @ ${this._hall} (${this._startDate} → ${this._endDate})`;
  }

  public static fromJSON(o: any): Exhibition {
    return new Exhibition(
      o.id, o.name, o.startDate, o.endDate,
      o.hall, o.curator, o.description,
    );
  }
}
