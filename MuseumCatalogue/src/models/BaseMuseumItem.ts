import type { IMuseumItem } from "./IMuseumItem";

/**
 * BaseMuseumItem
 * Abstract base class for all museum entities.
 * Demonstrates encapsulation (private id field) and inheritance.
 * Concrete subclasses MUST implement getDisplayInfo().
 */
export abstract class BaseMuseumItem implements IMuseumItem {
  // Encapsulated id field, accessible only through getter/setter
  private _id: string;

  constructor(id: string) {
    this._id = id;
  }

  // Getter for id
  public get id(): string {
    return this._id;
  }

  // Setter for id (with simple validation)
  public set id(value: string) {
    if (!value || value.trim().length === 0) {
      throw new Error("id cannot be empty");
    }
    this._id = value;
  }

  // Polymorphic method — each subclass provides its own implementation.
  public abstract getDisplayInfo(): string;
}
