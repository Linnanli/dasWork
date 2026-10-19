export interface PeopleReturnPosition {
  search: string;
  userId: string;
  generation: number;
  personId: string;
  scrollX: number;
  scrollY: number;
}

export interface PeopleNavigationState {
  peopleReturnPosition?: PeopleReturnPosition;
}
