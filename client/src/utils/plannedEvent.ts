// A class that another page asked to plan (for example from the doubts a class shares). The
// Schedule opens its form with this filled in; nothing is saved or sent until the person saves it.
export interface PlannedEvent { title: string; guests: string[]; description: string; addMeet: boolean }

let planned: PlannedEvent | null = null;

export const planEvent = (event: PlannedEvent) => { planned = event; };

export const takePlannedEvent = () => {
  const event = planned;
  planned = null;
  return event;
};
